from __future__ import annotations

import hashlib
import re
from collections.abc import Iterable, Sequence
from copy import deepcopy
from dataclasses import asdict, dataclass, fields
from enum import Enum
from pathlib import Path
from threading import Lock
from typing import Any, Protocol

from .event_payload import check_evidence_refs, normalize_payload
from .run_contracts import RunEnvelopeV1, canonical_json_bytes
from .source_refs import REPOSITORY_ROOT, SourceRefV1, source_ref_for


class ForgeEventType(str, Enum):
    RUN_OPENED = "run.opened"
    TASK_DECLARED = "task.declared"
    PARENTS_LOADED = "parents.loaded"
    CHILD_BRED = "child.bred"
    CHILDREN_RANKED = "children.ranked"
    ROLLBACK_SNAPSHOT_CAPTURED = "rollback.snapshot_captured"
    PUBLIC_CASE_STARTED = "public.case_started"
    PUBLIC_CASE_PASSED = "public.case_passed"
    PUBLIC_CASE_FAILED = "public.case_failed"
    PUBLIC_SUITE_PASSED = "public.suite.passed"
    PUBLIC_SUITE_FAILED = "public.suite.failed"
    HIDDEN_ACCESS_CONSUMED = "hidden.access_consumed"
    HIDDEN_SUITE_PASSED = "hidden.suite.passed"
    HIDDEN_SUITE_FAILED = "hidden.suite.failed"
    ROLLBACK_RESTORED = "rollback.restored"
    ADMISSION_PREPARED = "admission.prepared"
    ADMISSION_COMMITTED = "admission.committed"
    ADMISSION_ABORTED = "admission.aborted"
    LINEAGE_EDGE_CREATED = "lineage.edge_created"
    PRIOR_VERIFIED_UPDATED = "prior.verified_updated"
    MANIFEST_SEALED = "manifest.sealed"


@dataclass(frozen=True)
class DomainEventV1:
    schema: str
    run_id: str
    seq: int
    event_type: ForgeEventType
    caused_by: str | None
    source_ref: SourceRefV1
    evidence_refs: list[str]
    payload: dict[str, Any]
    event_id: str
    prev_hash: str
    event_hash: str


@dataclass(frozen=True, slots=True)
class RecorderContext:
    """Immutable scalar state for a line callback running inside emit's lock."""
    seq: int
    run_id: str
    event_id: str
    caused_by: str | None
    event_type: ForgeEventType
    gate_key: tuple | None


_SCHEMA = "ancestral_program_forge_event/v1"
_GENESIS = "0" * 64
_EVENT_FIELDS = frozenset(field.name for field in fields(DomainEventV1))
_CHAIN_FIELDS = frozenset({"event_id", "prev_hash", "event_hash"})


def _check_cause(kind: ForgeEventType, cause: str | None, seen: set[str]) -> None:
    if not seen:
        if kind != ForgeEventType.RUN_OPENED or cause is not None:
            raise ValueError("the chain must start with run.opened and a null cause")
    elif kind == ForgeEventType.RUN_OPENED or cause not in seen:
        raise ValueError("successors require an earlier event ID in the same run")


def _hashes(body: dict, prev_hash: str) -> tuple[str, str]:
    event_id = "sha256:" + hashlib.sha256(canonical_json_bytes(body)).hexdigest()
    linked = dict(body, event_id=event_id, prev_hash=prev_hash)
    return event_id, hashlib.sha256(canonical_json_bytes(linked)).hexdigest()


class ForgeEventSink(Protocol):
    def emit(
        self, event_type: ForgeEventType, payload: dict[str, Any], evidence_refs: Sequence[str],
        caused_by: str | None, source_symbol: object,
    ) -> DomainEventV1 | None: ...


class NullEventSink:
    def emit(
        self, event_type: ForgeEventType, payload: dict[str, Any], evidence_refs: Sequence[str],
        caused_by: str | None, source_symbol: object,
    ) -> None:
        return None


class HashChainEventRecorder:
    def __init__(self, envelope: RunEnvelopeV1, *, source_root: Path = REPOSITORY_ROOT) -> None:
        if not isinstance(envelope, RunEnvelopeV1):
            raise TypeError("envelope must be a RunEnvelopeV1")
        self._run_id = envelope.run_id
        self._source_root = Path(source_root).resolve(strict=True)
        self._events: list[tuple[DomainEventV1, RecorderContext]] = []
        self._seen: set[str] = set()
        self._lock = Lock()

    @property
    def trace_context(self) -> RecorderContext | None:
        return self._events[-1][1] if self._events else None

    @property
    def events(self) -> tuple[DomainEventV1, ...]:
        with self._lock:
            return tuple(deepcopy(event) for event, _ in self._events)

    def emit(
        self, event_type: ForgeEventType, payload: dict[str, Any], evidence_refs: Sequence[str],
        caused_by: str | None, source_symbol: object,
    ) -> DomainEventV1:
        payload, evidence_refs = deepcopy((payload, evidence_refs))
        kind = ForgeEventType(event_type)
        payload = normalize_payload(kind, payload)
        check_evidence_refs(evidence_refs)
        source = source_ref_for(source_symbol, self._source_root)
        with self._lock:
            _check_cause(kind, caused_by, self._seen)
            previous = self._events[-1][0].event_hash if self._events else _GENESIS
            body = {
                "schema": _SCHEMA,
                "run_id": self._run_id,
                "seq": len(self._events),
                "event_type": kind,
                "caused_by": caused_by,
                "source_ref": asdict(source),
                "evidence_refs": list(evidence_refs),
                "payload": payload,
            }
            event_id, event_hash = _hashes(body, previous)
            event = DomainEventV1(
                **dict(body, source_ref=source),
                event_id=event_id,
                prev_hash=previous,
                event_hash=event_hash,
            )
            gate_key = None
            if kind.value.startswith("hidden."):
                gate_key = tuple(payload.get(key) for key in (
                    "trial_id", "child_id", "fixture_pack_id", "access_count", "heldout_commitment_sha256",
                ))
            context = RecorderContext(event.seq, event.run_id, event_id, caused_by, kind, gate_key)
            self._events.append((event, context))
            self._seen.add(event_id)
            return deepcopy(event)


def verify_event_chain(events: Iterable[DomainEventV1 | dict]) -> bool:
    """Verify a nonempty prefix from genesis. A final head is bound by the sealed manifest."""
    previous = _GENESIS
    seen: set[str] = set()
    run_id = None
    try:
        for seq, event in enumerate(events):
            row = asdict(event) if isinstance(event, DomainEventV1) else event
            if not isinstance(row, dict) or row.keys() != _EVENT_FIELDS:
                return False
            if row["schema"] != _SCHEMA or type(row["seq"]) is not int or row["seq"] != seq:
                return False
            if not re.fullmatch(r"sha256:[0-9a-f]{64}", row["run_id"]):
                return False
            if seq == 0:
                run_id = row["run_id"]
            if row["run_id"] != run_id or row["prev_hash"] != previous:
                return False
            kind = ForgeEventType(row["event_type"])
            _check_cause(kind, row["caused_by"], seen)
            SourceRefV1(**row["source_ref"])
            if not isinstance(row["evidence_refs"], list):
                return False
            normalize_payload(kind, row["payload"])
            check_evidence_refs(row["evidence_refs"])
            body = {k: v for k, v in row.items() if k not in _CHAIN_FIELDS}
            event_id, event_hash = _hashes(body, previous)
            if row["event_id"] != event_id or row["event_hash"] != event_hash or event_id in seen:
                return False
            previous = event_hash
            seen.add(event_id)
    except (ValueError, TypeError, RecursionError):
        return False
    return bool(seen)
