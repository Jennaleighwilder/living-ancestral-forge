from __future__ import annotations

import hashlib
import shutil
from dataclasses import dataclass
from pathlib import Path
from stat import S_IMODE

from .events import ForgeEventSink
from .observation import emit_event


class RollbackError(RuntimeError):
    pass


@dataclass(frozen=True)
class SnapshotEntry:
    relative: str
    kind: str
    mode: int
    payload: bytes | None


def _entries(root: Path) -> tuple[SnapshotEntry, ...]:
    root = Path(root)
    entries = [SnapshotEntry(".", "directory", S_IMODE(root.stat().st_mode), None)]
    for path in sorted(
        root.rglob("*"), key=lambda item: item.relative_to(root).as_posix()
    ):
        relative = path.relative_to(root).as_posix()
        if path.is_symlink():
            raise RollbackError(f"symlink is outside the V1 rollback envelope: {path}")
        mode = S_IMODE(path.stat().st_mode)
        if path.is_dir():
            entries.append(SnapshotEntry(relative, "directory", mode, None))
        elif path.is_file():
            entries.append(SnapshotEntry(relative, "file", mode, path.read_bytes()))
        else:
            raise RollbackError(f"unsupported filesystem entry: {path}")
    return tuple(entries)


def _hash_entry(digest, entry: SnapshotEntry) -> None:
    relative = entry.relative.encode("utf-8")
    kind = entry.kind.encode("ascii")
    mode = entry.mode.to_bytes(4, "big")
    payload = entry.payload or b""
    for value in (relative, kind, mode, payload):
        digest.update(len(value).to_bytes(8, "big"))
        digest.update(value)


def tree_sha256(root: Path) -> str:
    digest = hashlib.sha256()
    for entry in _entries(Path(root)):
        _hash_entry(digest, entry)
    return digest.hexdigest()


class RollbackGuard:
    """Restore the V1 workspace envelope: topology, bytes, and permission modes."""

    def __init__(self, root: Path, *, event_sink: ForgeEventSink | None = None) -> None:
        self._event_sink = event_sink
        self.root = Path(root)
        self.before_hash: str | None = None
        self.after_hash: str | None = None
        self.restored = False
        self._snapshot: tuple[SnapshotEntry, ...] = ()

    def __enter__(self) -> RollbackGuard:
        if not self.root.is_dir():
            raise RollbackError(f"rollback root must be an existing directory: {self.root}")
        self._snapshot = _entries(self.root)
        self.before_hash = tree_sha256(self.root)
        if self._event_sink is not None:
            emit_event(self._event_sink, "rollback.snapshot_captured", RollbackGuard.__enter__,
                       before_sha256=self.before_hash)
        return self

    def _restore(self) -> None:
        for child in tuple(self.root.iterdir()):
            if child.is_dir() and not child.is_symlink():
                shutil.rmtree(child)
            else:
                child.unlink()
        directories = [entry for entry in self._snapshot if entry.kind == "directory"]
        files = [entry for entry in self._snapshot if entry.kind == "file"]

        for entry in directories:
            if entry.relative != ".":
                (self.root / entry.relative).mkdir(parents=True, exist_ok=True)
        for entry in files:
            target = self.root / entry.relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(entry.payload or b"")
            target.chmod(entry.mode)

        for entry in sorted(
            directories,
            key=lambda item: item.relative.count("/"),
            reverse=True,
        ):
            target = self.root if entry.relative == "." else self.root / entry.relative
            target.chmod(entry.mode)

    def __exit__(self, exc_type, exc, traceback) -> bool:
        self._restore()
        self.after_hash = tree_sha256(self.root)
        self.restored = self.after_hash == self.before_hash
        if not self.restored:
            raise RollbackError(
                f"rollback hash mismatch: before={self.before_hash} after={self.after_hash}"
            )
        if self._event_sink is not None:
            emit_event(self._event_sink, "rollback.restored", RollbackGuard.__exit__,
                       before_sha256=self.before_hash, after_sha256=self.after_hash, restored=self.restored)
        return False
