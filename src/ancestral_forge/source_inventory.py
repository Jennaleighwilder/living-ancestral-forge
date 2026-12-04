"""Portable byte inventory for traced Forge Python sources."""
from __future__ import annotations

import ast
import hashlib
import re
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from pathlib import Path

from .run_contracts import canonical_json_bytes
from .source_refs import REPOSITORY_ROOT, SOURCE_PATH_PATTERN, SourceRefV1


PACKAGE = Path("src/ancestral_forge")
_INDEX_PATH = (PACKAGE / "source_refs.py").as_posix()
_SCHEMA = "ancestral_program_forge_source_inventory/v1"


def _check_path(path: str) -> None:
    if not path.startswith("src/ancestral_forge/") or not re.fullmatch(SOURCE_PATH_PATTERN, path):
        raise ValueError("expected a relative Forge package source path")


class OutsideForgePackage(ValueError):
    """A package-local filename was resolved to an existing external target."""


def resolve_source(path: str | Path, root: Path) -> tuple[str, Path]:
    """Resolve aliases to their canonical source identity under the package."""
    path = Path(path)
    relative = (path.relative_to(root) if path.is_absolute() else path).as_posix()
    _check_path(relative)
    resolved = (root / relative).resolve(strict=True)
    if not resolved.is_relative_to(root / PACKAGE):
        raise OutsideForgePackage("resolved source is outside the Forge package")
    canonical = resolved.relative_to(root).as_posix()
    _check_path(canonical)
    if not resolved.is_file():
        raise ValueError("source must be a regular file")
    return canonical, resolved


@dataclass(frozen=True, slots=True)
class SourceFileV1:
    path: str
    file_sha256: str
    size_bytes: int
    line_count: int

    def __post_init__(self) -> None:
        _check_path(self.path)
        if not re.fullmatch(r"[0-9a-f]{64}", self.file_sha256):
            raise ValueError("invalid source digest")
        if any(type(n) is not int or n < 0 for n in (self.size_bytes, self.line_count)):
            raise ValueError("invalid source size")

    @classmethod
    def from_bytes(cls, path: str, raw: bytes) -> SourceFileV1:
        return cls(path, hashlib.sha256(raw).hexdigest(), len(raw), len(raw.splitlines()))


@dataclass(frozen=True)
class SourceExclusionV1(SourceRefV1):
    reason: str


def _cached_index_span(raw: bytes, source: SourceFileV1) -> SourceExclusionV1:
    matches = [node for node in ast.parse(raw).body
               if isinstance(node, ast.FunctionDef) and node.name == "_source_index"]
    if len(matches) != 1:
        raise ValueError("source inventory requires a unique AST cache definition")
    node = matches[0]
    start = min([node.lineno, *(decorator.lineno for decorator in node.decorator_list)])
    return SourceExclusionV1(source.path, start, node.end_lineno, source.file_sha256,
                             "process_cached_source_index")


@dataclass(frozen=True)
class TraceAnchorV1:
    run_id: str
    record_count: int
    final_head: str
    jsonl_sha256: str
    gzip_sha256: str

    def __post_init__(self) -> None:
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", self.run_id):
            raise ValueError("invalid trace anchor run ID")
        if type(self.record_count) is not int or self.record_count < 1:
            raise ValueError("invalid trace anchor count")
        if not all(re.fullmatch(r"[0-9a-f]{64}", digest) for digest in
                   (self.final_head, self.jsonl_sha256, self.gzip_sha256)):
            raise ValueError("invalid trace anchor digest")


@dataclass(frozen=True)
class SourceInventoryV1:
    schema: str
    files: tuple[SourceFileV1, ...]
    exclusions: tuple[SourceExclusionV1, ...]
    trace_anchor: TraceAnchorV1 | None = None

    @classmethod
    def from_wire(cls, value: dict) -> SourceInventoryV1:
        if value.keys() != {"schema", "files", "exclusions", "trace_anchor"} or value["schema"] != _SCHEMA:
            raise ValueError("invalid inventory header")
        if not all(isinstance(value[k], (list, tuple)) for k in ("files", "exclusions")):
            raise ValueError("invalid inventory lists")
        files = tuple(SourceFileV1(**entry) for entry in value["files"])
        paths = [entry.path for entry in files]
        if not paths or paths != sorted(set(paths)):
            raise ValueError("sources must be unique, sorted and nonempty")
        exclusions = tuple(SourceExclusionV1(**entry) for entry in value["exclusions"])
        if _INDEX_PATH in paths:
            source = files[paths.index(_INDEX_PATH)]
            if len(exclusions) != 1 or (
                exclusions[0].path != source.path or exclusions[0].file_sha256 != source.file_sha256
                or exclusions[0].end_line > source.line_count or exclusions[0].reason != "process_cached_source_index"
            ):
                raise ValueError("invalid cache exclusion")
        elif exclusions:
            raise ValueError("exclusion outside the source inventory")
        anchor = None if value["trace_anchor"] is None else TraceAnchorV1(**value["trace_anchor"])
        return cls(_SCHEMA, files, exclusions, anchor)


def build_source_inventory(
    paths: Iterable[str | Path], root: Path = REPOSITORY_ROOT, *, trace_anchor: TraceAnchorV1 | None = None,
) -> SourceInventoryV1:
    root = Path(root).resolve(strict=True)
    sources = dict(resolve_source(path, root) for path in paths)
    if not sources:
        raise ValueError("at least one source is required")
    files = []
    exclusions = []
    for relative, path in sorted(sources.items()):
        raw = path.read_bytes()
        entry = SourceFileV1.from_bytes(relative, raw)
        files.append(entry)
        if relative == _INDEX_PATH:
            exclusions.append(_cached_index_span(raw, entry))
    return SourceInventoryV1(_SCHEMA, tuple(files), tuple(exclusions), trace_anchor)


def verify_source_inventory(inventory: SourceInventoryV1 | dict, root: Path) -> bool:
    """Verify source bytes and exact exclusions. verify_trace checks the trace anchor."""
    try:
        wire = asdict(inventory) if isinstance(inventory, SourceInventoryV1) else inventory
        declared = SourceInventoryV1.from_wire(wire)
        actual = build_source_inventory((source.path for source in declared.files), root,
                                        trace_anchor=declared.trace_anchor)
        return canonical_json_bytes(wire) == canonical_json_bytes(asdict(actual))
    except (AttributeError, OSError, SyntaxError, TypeError, ValueError):
        return False
