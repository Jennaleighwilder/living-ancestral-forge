"""Line accounting for one Forge run. Frame data is limited to filename/line.

The process-cached AST index is not a domain operation. Its exact definition
span and source hash are recorded in the inventory for cold/warm reproducibility.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import re
import sys
import zlib
from collections.abc import Iterator
from dataclasses import asdict, dataclass, fields
from pathlib import Path

from .events import ForgeEventType, HashChainEventRecorder, RecorderContext
from .experiment import _fixtures
from .run_contracts import canonical_json_bytes
from .source_inventory import (PACKAGE, OutsideForgePackage, SourceFileV1, SourceInventoryV1, TraceAnchorV1,
                               build_source_inventory, resolve_source, verify_source_inventory)
from .source_refs import REPOSITORY_ROOT, _source_index, source_ref_for


_SCHEMA = "ancestral_program_forge_line_trace/v1"
_GENESIS = "0" * 64
_IDENTIFIER = re.compile(r"sha256:[0-9a-f]{64}")
_PHASES = frozenset(kind.value.split(".")[0] for kind in ForgeEventType)


@dataclass(frozen=True, slots=True)
class TraceRecordV1:
    schema: str
    seq: int
    run_id: str
    phase: str | None
    event_id: str | None
    caused_by: str | None
    path: str | None
    line: int | None
    file_sha256: str | None
    heldout_commitment_sha256: str | None
    prev_hash: str
    trace_hash: str


_FIELDS = frozenset(field.name for field in fields(TraceRecordV1))


class LineTraceCollector:
    def __init__(self, run_id: str, recorder: HashChainEventRecorder, *, root: Path = REPOSITORY_ROOT):
        if not _IDENTIFIER.fullmatch(run_id):
            raise ValueError("invalid trace run ID")
        self._run_id = run_id
        self._recorder = recorder
        self._root = Path(root).resolve(strict=True)
        self._prefix = str(self._root / PACKAGE) + os.sep
        self._index_span = source_ref_for(_source_index.__wrapped__)
        self._fixture_span = source_ref_for(_fixtures)
        self._sources: dict[str, SourceFileV1 | None] = {}
        self._pulses: list[tuple[SourceFileV1, int, RecorderContext | None, str | None]] = []
        self._context: RecorderContext | None = None
        self._gate: tuple | None = None
        self._failed = False

    def _sync(self) -> None:
        current = self._recorder.trace_context
        if current is self._context:
            return
        seq = 0 if self._context is None else self._context.seq + 1
        if current is None or current.run_id != self._run_id or current.seq != seq:
            raise ValueError("trace event context is discontinuous or belongs to another run")
        kind = current.event_type
        if kind is ForgeEventType.HIDDEN_ACCESS_CONSUMED:
            gate = current.gate_key
            if self._gate is not None or not gate or any(value is None for value in gate):
                raise ValueError("invalid hidden trace interval")
            if not re.fullmatch(r"[0-9a-f]{64}", gate[-1]):
                raise ValueError("hidden trace interval requires a commitment")
            self._gate = gate
        elif kind in (ForgeEventType.HIDDEN_SUITE_FAILED, ForgeEventType.HIDDEN_SUITE_PASSED):
            result = current.gate_key
            if self._gate is None:
                # The legacy verifier can report zero accesses without opening the gate.
                if result is None or result[3] != 0:
                    raise ValueError("hidden result requires a matching access event")
            elif result != self._gate:
                raise ValueError("hidden trace interval does not match its result")
            self._gate = None
        elif kind is ForgeEventType.MANIFEST_SEALED and self._gate is not None:
            raise ValueError("manifest sealed inside an active hidden interval")
        self._context = current

    def _dispatch(self, frame, event, arg):
        filename = frame.f_code.co_filename
        if event != "call" or not filename.startswith(self._prefix) or not filename.endswith(".py"):
            return None
        if frame.f_code is LineTraceCollector.public_records.__code__:
            return None
        try:
            if filename not in self._sources:
                try:
                    relative, path = resolve_source(filename, self._root)
                except OutsideForgePackage:
                    self._sources[filename] = None
                else:
                    self._sources[filename] = SourceFileV1.from_bytes(relative, path.read_bytes())
            source = self._sources[filename]
            if source is None:
                return None
            span = self._index_span
            if (source.path == span.path and source.file_sha256 == span.file_sha256
                    and span.start_line <= frame.f_code.co_firstlineno <= span.end_line):
                return None
            return self._line
        except BaseException:
            self._failed = True
            raise

    def _line(self, frame, event, arg):
        if event == "line":
            try:
                self._sync()
                source = self._sources[frame.f_code.co_filename]
                commitment = self._gate[-1] if self._gate is not None else None
                self._pulses.append((source, frame.f_lineno, self._context, commitment))
            except BaseException:
                self._failed = True
                raise
        return self._line

    def run(self, operation, /, *args, **kwargs):
        prior = sys.gettrace()
        try:
            sys.settrace(self._dispatch)
            result = operation(*args, **kwargs)
            if self._failed:
                raise ValueError("Forge line collection failed")
            return result
        except BaseException:
            self._failed = True
            raise
        finally:
            sys.settrace(prior)

    def _rows(self, *, public: bool):
        previous = _GENESIS
        for seq in range(len(self._pulses)):
            source, line, context, commitment = self._pulses[seq]
            fixture = self._fixture_span
            redacted = public and (commitment is not None or
                (source.path == fixture.path and fixture.start_line <= line <= fixture.end_line))
            row = {
                "schema": _SCHEMA, "seq": seq, "run_id": self._run_id,
                "phase": context.event_type.value.split(".")[0] if context else None,
                "event_id": context.event_id if context else None,
                "caused_by": context.caused_by if context else None,
                "path": None if redacted else source.path,
                "line": None if redacted else line,
                "file_sha256": None if redacted else source.file_sha256,
                "heldout_commitment_sha256": commitment if redacted else None,
                "prev_hash": previous,
            }
            previous = hashlib.sha256(canonical_json_bytes(row)).hexdigest()
            row["trace_hash"] = previous
            yield row

    def public_records(self) -> tuple[TraceRecordV1, ...]:
        """Snapshot for a live observer. Historical hidden pulses stay commitment-only."""
        active = sys.gettrace()
        observing_here = active == self._dispatch
        if observing_here:
            sys.settrace(None)
        try:
            return tuple(TraceRecordV1(**row) for row in self._rows(public=True))
        finally:
            if observing_here:
                sys.settrace(active)

    def export(self, directory: Path) -> TraceAnchorV1:
        """Write sealed exact records inside the caller's staged output transaction."""
        self._sync()
        if (self._failed or not self._pulses or self._context is None
                or self._context.event_type is not ForgeEventType.MANIFEST_SEALED):
            raise ValueError("exact trace export requires a completed, sealed run")
        trace_path = directory / "trace.jsonl.gz"
        jsonl_digest = hashlib.sha256()
        with trace_path.open("wb") as raw:
            with gzip.GzipFile(filename="", mode="wb", fileobj=raw, compresslevel=1, mtime=0) as compressed:
                for row in self._rows(public=False):
                    line = canonical_json_bytes(row) + b"\n"
                    jsonl_digest.update(line)
                    compressed.write(line)
        with trace_path.open("rb") as raw:
            gzip_digest = hashlib.file_digest(raw, "sha256").hexdigest()
        anchor = TraceAnchorV1(self._run_id, len(self._pulses), row["trace_hash"], jsonl_digest.hexdigest(),
                               gzip_digest)
        inventory = build_source_inventory({pulse[0].path for pulse in self._pulses}, self._root,
                                           trace_anchor=anchor)
        inventory_path = directory / "source-inventory.json"
        inventory_path.write_bytes(canonical_json_bytes(asdict(inventory)) + b"\n")
        raw_inventory = inventory_path.read_bytes()
        wire = json.loads(raw_inventory)
        if (raw_inventory != canonical_json_bytes(asdict(inventory)) + b"\n"
                or not verify_source_inventory(wire, self._root)):
            raise ValueError("source inventory verification failed")
        if not verify_trace(trace_path, wire, run_id=self._run_id):
            raise ValueError("line trace verification failed")
        return anchor


def _trace_lines(path: Path, gzip_sha256: str) -> Iterator[bytes]:
    """Yield LF-terminated lines from exactly one fully consumed gzip member."""
    decoder = zlib.decompressobj(16 + zlib.MAX_WBITS)
    digest = hashlib.sha256()
    pending = bytearray()
    with Path(path).open("rb") as stream:
        if stream.read(8) != b"\x1f\x8b\x08" + bytes(5):
            raise ValueError("invalid trace gzip header")
        stream.seek(0)
        while compressed := stream.read(16 * 1024):
            digest.update(compressed)
            pieces = decoder.decompress(compressed).split(b"\n")
            if decoder.unused_data:
                raise ValueError("unexpected bytes after the trace gzip member")
            for piece in pieces[:-1]:
                pending.extend(piece)
                pending.append(10)
                yield bytes(pending)
                pending.clear()
            pending.extend(pieces[-1])
    if not decoder.eof or pending or digest.hexdigest() != gzip_sha256:
        raise ValueError("incomplete or changed gzip trace")


def verify_trace(
    path: Path, inventory: SourceInventoryV1 | dict, *, run_id: str | None = None,
    expected_head: str | None = None, expected_count: int | None = None,
) -> bool:
    """Verify the gzip, canonical JSONL, source references and persisted terminal anchor."""
    try:
        wire = asdict(inventory) if isinstance(inventory, SourceInventoryV1) else inventory
        declared = SourceInventoryV1.from_wire(wire)
        anchor = declared.trace_anchor
        if anchor is None or (run_id is not None and run_id != anchor.run_id):
            return False
        if expected_head is not None and expected_head != anchor.final_head:
            return False
        if expected_count is not None and (type(expected_count) is not int or expected_count != anchor.record_count):
            return False
        sources = {entry.path: entry for entry in declared.files}
        excluded = {entry.path: entry for entry in declared.exclusions}
        seen = set()
        count = 0
        previous = _GENESIS
        jsonl_digest = hashlib.sha256()
        for raw in _trace_lines(path, anchor.gzip_sha256):
            jsonl_digest.update(raw)
            row = json.loads(raw)
            if raw != canonical_json_bytes(row) + b"\n" or row.keys() != _FIELDS:
                return False
            if (row["schema"] != _SCHEMA or type(row["seq"]) is not int or row["seq"] != count
                    or row["run_id"] != anchor.run_id or row["prev_hash"] != previous
                    or row["heldout_commitment_sha256"] is not None):
                return False
            source = sources[row["path"]]
            line = row["line"]
            if (type(line) is not int or not 1 <= line <= source.line_count
                    or row["file_sha256"] != source.file_sha256):
                return False
            span = excluded.get(source.path)
            if span and span.start_line <= line <= span.end_line:
                return False
            if row["event_id"] is None:
                if row["phase"] is not None or row["caused_by"] is not None:
                    return False
            elif (not _IDENTIFIER.fullmatch(row["event_id"]) or row["phase"] not in _PHASES
                  or (row["caused_by"] is not None and not _IDENTIFIER.fullmatch(row["caused_by"]))):
                return False
            recorded = row.pop("trace_hash")
            previous = hashlib.sha256(canonical_json_bytes(row)).hexdigest()
            if recorded != previous:
                return False
            seen.add(source.path)
            count += 1
        return (count == anchor.record_count and previous == anchor.final_head and seen == sources.keys()
                and jsonl_digest.hexdigest() == anchor.jsonl_sha256)
    except (AttributeError, EOFError, KeyError, OSError, RecursionError, TypeError, ValueError, zlib.error):
        return False
