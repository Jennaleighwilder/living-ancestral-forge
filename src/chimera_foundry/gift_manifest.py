"""Deterministic closure and fail-closed verification for Wren gifts."""

from __future__ import annotations

import hashlib
import os
import re
import stat
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from types import MappingProxyType
from typing import Mapping

from .canonical import (
    ContractCanonicalizationError,
    canonical_json_bytes,
    contract_digest,
    strict_json_loads,
)


_MANIFEST_NAME = "GIFT_MANIFEST.json"
_ROOT_KIND = "chimera_foundry.wren_gift_root/v1"
_SCHEMA = "chimera_foundry.wren_gift_manifest/v1"
_DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")
_PATH = re.compile(
    r"^(?!/)(?![A-Za-z]:)(?!.*\\)(?!.*(?:^|/)\.\.?(?:/|$))(?!.*//)"
    r"[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*$"
)
_CLASSIFICATIONS = frozenset({"ADMITTED_OPERATOR", "SEALED_NEGATIVE", "ABSTENTION", "PARTIAL_RESULT"})
_MEDIA_MODES = frozenset({"SELF_CONTAINED", "DETACHED_HASH_BOUND_MEDIA", "NONE"})
_ROLES = frozenset(
    {
        "source-seal",
        "claims",
        "limitations",
        "human-guide",
        "ai-handoff",
        "operator-deck",
        "schema",
        "operator",
        "adapter",
        "harness",
        "public-fixture",
        "destructive-control",
        "receipt",
        "event",
        "lineage",
        "ablation",
        "counterexample",
        "cue-map",
        "audio-render-receipt",
        "audio-asset",
        "verifier",
        "replay",
        "return",
        "viewer",
        "mirror-dossier",
        "mirror-observation-ledger",
        "mirror-reflection",
        "murder-capsule-manifest",
        "murder-kernel",
        "murder-kernel-manifest",
        "murder-rules",
        "murder-rules-provenance",
        "murder-transcript",
        "murder-room-receipt",
        "murder-conductor-receipt",
        "murder-render-receipt",
        "murder-verification-key",
        "murder-verifier",
        "murder-descendant-receipt",
        "murder-descendant-evidence",
    }
)
_MAX_SAFE_INTEGER = 9_007_199_254_740_991


class GiftManifestError(ValueError):
    """Gift inventory, ancestry, or content identity failed closed."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise GiftManifestError(message)


def _digest(value: object, path: str) -> str:
    _require(type(value) is str and _DIGEST.fullmatch(value) is not None, f"{path} must be a SHA-256 digest")
    return value


def _bounded_integer(value: object, path: str, minimum: int = 0) -> int:
    _require(type(value) is int and minimum <= value <= _MAX_SAFE_INTEGER, f"{path} must be a bounded integer")
    return value


def _safe_path(value: object, path: str) -> str:
    _require(type(value) is str and _PATH.fullmatch(value) is not None, f"{path} must be a safe relative POSIX path")
    _require(value != _MANIFEST_NAME, f"{path} cannot name {_MANIFEST_NAME}")
    return value


def _exact_keys(value: Mapping[str, object], expected: tuple[str, ...], path: str) -> None:
    observed = set(value)
    wanted = set(expected)
    _require(observed == wanted, f"{path} fields differ; missing={sorted(wanted-observed)}, unknown={sorted(observed-wanted)}")


@dataclass(frozen=True, slots=True)
class GiftDescriptorV1:
    classification: str
    generation: int
    parent_gift_digest: str | None
    run_id: str
    commission_digest: str
    event_chain_head: str
    replay_digest: str
    operator_deck_digest: str
    media_mode: str
    roles: Mapping[str, str]

    def __post_init__(self) -> None:
        _require(self.classification in _CLASSIFICATIONS, "classification is outside the gift contract")
        _bounded_integer(self.generation, "generation")
        if self.generation == 0:
            _require(self.parent_gift_digest is None, "generation-zero gift cannot have a parent")
        else:
            _digest(self.parent_gift_digest, "parent_gift_digest")
        for name in ("run_id", "commission_digest", "event_chain_head", "replay_digest", "operator_deck_digest"):
            _digest(getattr(self, name), name)
        _require(self.media_mode in _MEDIA_MODES, "media_mode is outside the gift contract")
        _require(isinstance(self.roles, Mapping) and bool(self.roles), "roles must be a nonempty path mapping")
        normalized: dict[str, str] = {}
        for raw_path, role in self.roles.items():
            gift_path = _safe_path(raw_path, "roles path")
            _require(type(role) is str and role in _ROLES, f"unknown gift role for {gift_path}")
            _require(gift_path not in normalized, f"duplicate gift role path: {gift_path}")
            normalized[gift_path] = role
        object.__setattr__(self, "roles", MappingProxyType(dict(sorted(normalized.items()))))

    def to_mapping(self) -> dict[str, object]:
        return {
            "classification": self.classification,
            "generation": self.generation,
            "parent_gift_digest": self.parent_gift_digest,
            "run_id": self.run_id,
            "commission_digest": self.commission_digest,
            "event_chain_head": self.event_chain_head,
            "replay_digest": self.replay_digest,
            "operator_deck_digest": self.operator_deck_digest,
            "media_mode": self.media_mode,
            "roles": dict(self.roles),
        }


@dataclass(frozen=True, slots=True)
class GiftFileV1:
    path: str
    sha256: str
    byte_count: int
    role: str

    @classmethod
    def from_mapping(cls, value: object, index: int) -> "GiftFileV1":
        _require(type(value) is dict, f"files/{index} must be an object")
        _exact_keys(value, ("path", "sha256", "byte_count", "role"), f"files/{index}")
        path = _safe_path(value["path"], f"files/{index}/path")
        digest = _digest(value["sha256"], f"files/{index}/sha256")
        byte_count = _bounded_integer(value["byte_count"], f"files/{index}/byte_count")
        role = value["role"]
        _require(type(role) is str and role in _ROLES, f"files/{index}/role is unknown")
        return cls(path, digest, byte_count, role)

    def to_mapping(self) -> dict[str, object]:
        return {"path": self.path, "sha256": self.sha256, "byte_count": self.byte_count, "role": self.role}


@dataclass(frozen=True, slots=True)
class GiftManifestV1:
    gift_root_digest: str
    classification: str
    generation: int
    parent_gift_digest: str | None
    run_id: str
    commission_digest: str
    event_chain_head: str
    replay_digest: str
    operator_deck_digest: str
    media_mode: str
    files: tuple[GiftFileV1, ...]

    @classmethod
    def from_mapping(cls, value: object) -> "GiftManifestV1":
        _require(type(value) is dict, "gift manifest must be an object")
        keys = (
            "schema",
            "gift_root_digest",
            "classification",
            "generation",
            "parent_gift_digest",
            "run_id",
            "commission_digest",
            "event_chain_head",
            "replay_digest",
            "operator_deck_digest",
            "media_mode",
            "files",
        )
        _exact_keys(value, keys, "gift manifest")
        _require(value["schema"] == _SCHEMA, "gift manifest schema does not match")
        root = _digest(value["gift_root_digest"], "gift_root_digest")
        classification = value["classification"]
        _require(classification in _CLASSIFICATIONS, "classification is outside the gift contract")
        generation = _bounded_integer(value["generation"], "generation")
        parent = value["parent_gift_digest"]
        if generation == 0:
            _require(parent is None, "generation-zero gift cannot have a parent")
        else:
            parent = _digest(parent, "parent_gift_digest")
        run_id = _digest(value["run_id"], "run_id")
        commission = _digest(value["commission_digest"], "commission_digest")
        event_head = _digest(value["event_chain_head"], "event_chain_head")
        replay = _digest(value["replay_digest"], "replay_digest")
        operator_deck = _digest(value["operator_deck_digest"], "operator_deck_digest")
        media_mode = value["media_mode"]
        _require(media_mode in _MEDIA_MODES, "media_mode is outside the gift contract")
        raw_files = value["files"]
        _require(type(raw_files) is list and bool(raw_files), "files must be a nonempty array")
        files = tuple(GiftFileV1.from_mapping(item, index) for index, item in enumerate(raw_files))
        paths = [item.path for item in files]
        digests = [item.sha256 for item in files]
        _require(paths == sorted(paths), "gift file inventory must be path-sorted")
        _require(len(paths) == len(set(paths)), "gift file inventory repeats a path")
        _require(len(digests) == len(set(digests)), "gift file inventory repeats a content digest")
        manifest = cls(
            root,
            classification,
            generation,
            parent,
            run_id,
            commission,
            event_head,
            replay,
            operator_deck,
            media_mode,
            files,
        )
        _require(root == contract_digest(_ROOT_KIND, manifest.unsigned_mapping()), "gift root digest does not match manifest")
        return manifest

    def unsigned_mapping(self) -> dict[str, object]:
        return {
            "schema": _SCHEMA,
            "classification": self.classification,
            "generation": self.generation,
            "parent_gift_digest": self.parent_gift_digest,
            "run_id": self.run_id,
            "commission_digest": self.commission_digest,
            "event_chain_head": self.event_chain_head,
            "replay_digest": self.replay_digest,
            "operator_deck_digest": self.operator_deck_digest,
            "media_mode": self.media_mode,
            "files": [item.to_mapping() for item in self.files],
        }

    def to_mapping(self) -> dict[str, object]:
        return {**self.unsigned_mapping(), "gift_root_digest": self.gift_root_digest}


@dataclass(frozen=True, slots=True)
class GiftVerification:
    verified: bool
    gift_root_digest: str | None
    classification: str | None
    errors: tuple[str, ...]

    def to_mapping(self) -> dict[str, object]:
        return {
            "verified": self.verified,
            "gift_root_digest": self.gift_root_digest,
            "classification": self.classification,
            "errors": list(self.errors),
        }


@dataclass(frozen=True, slots=True)
class _FileStamp:
    device: int
    inode: int
    mode: int
    size: int
    modified_ns: int


def _stamp(value: os.stat_result) -> _FileStamp:
    return _FileStamp(value.st_dev, value.st_ino, value.st_mode, value.st_size, value.st_mtime_ns)


def _gift_root(root: Path) -> Path:
    absolute = root.absolute()
    try:
        mode = absolute.lstat().st_mode
    except OSError as exc:
        raise GiftManifestError("gift root is unavailable") from exc
    _require(stat.S_ISDIR(mode) and not stat.S_ISLNK(mode), "gift root must be a real directory")
    return absolute


def _parents(paths: set[str]) -> set[str]:
    return {
        parent.as_posix()
        for name in paths
        for parent in PurePosixPath(name).parents
        if parent.as_posix() != "."
    }


def _scan(root: Path) -> tuple[dict[str, _FileStamp], set[str]]:
    files: dict[str, _FileStamp] = {}
    directories: set[str] = set()
    pending = [root]
    while pending:
        directory = pending.pop()
        try:
            entries = tuple(os.scandir(directory))
        except OSError as exc:
            raise GiftManifestError("gift inventory is unavailable") from exc
        for entry in entries:
            path = Path(entry.path)
            relative = path.relative_to(root).as_posix()
            _require(_PATH.fullmatch(relative) is not None, f"unsafe gift path: {relative}")
            try:
                observed = entry.stat(follow_symlinks=False)
            except OSError as exc:
                raise GiftManifestError(f"gift inventory entry is unavailable: {relative}") from exc
            if stat.S_ISDIR(observed.st_mode):
                directories.add(relative)
                pending.append(path)
            else:
                _require(stat.S_ISREG(observed.st_mode), f"gift entry is not a regular file: {relative}")
                files[relative] = _stamp(observed)
    return files, directories


def _read_stable_bytes(path: Path) -> bytes:
    flags = os.O_RDONLY
    flags |= getattr(os, "O_CLOEXEC", 0)
    flags |= getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(path, flags)
    except OSError as exc:
        raise GiftManifestError(f"gift file is unavailable: {path.name}") from exc
    try:
        before = _stamp(os.fstat(descriptor))
        _require(stat.S_ISREG(before.mode), f"gift entry is not a regular file: {path.name}")
        chunks: list[bytes] = []
        while True:
            block = os.read(descriptor, 1024 * 1024)
            if not block:
                break
            chunks.append(block)
        after = _stamp(os.fstat(descriptor))
    finally:
        os.close(descriptor)
    try:
        named = _stamp(path.lstat())
    except OSError as exc:
        raise GiftManifestError(f"gift file disappeared during read: {path.name}") from exc
    _require(before == after == named, f"gift file changed during read: {path.name}")
    return b"".join(chunks)


def _compile_files(root: Path, descriptor: GiftDescriptorV1) -> tuple[GiftFileV1, ...]:
    initial, directories = _scan(root)
    _require(_MANIFEST_NAME not in initial, f"{_MANIFEST_NAME} already exists")
    expected = set(descriptor.roles)
    _require(set(initial) == expected, f"gift stage inventory mismatch: {sorted(set(initial) ^ expected)}")
    _require(directories == _parents(expected), f"gift stage directory mismatch: {sorted(directories ^ _parents(expected))}")
    result: list[GiftFileV1] = []
    digests: set[str] = set()
    for relative in sorted(expected):
        raw = _read_stable_bytes(root / relative)
        digest = "sha256:" + hashlib.sha256(raw).hexdigest()
        _require(digest not in digests, f"gift stage repeats a content digest: {relative}")
        digests.add(digest)
        result.append(GiftFileV1(relative, digest, len(raw), descriptor.roles[relative]))
    final, final_directories = _scan(root)
    _require(initial == final and directories == final_directories, "gift inventory changed during compilation")
    return tuple(result)


def compile_gift(stage: Path, descriptor: GiftDescriptorV1) -> GiftManifestV1:
    """Close an exact staged directory and publish its canonical manifest atomically."""

    root = _gift_root(stage)
    _require(type(descriptor) is GiftDescriptorV1, "descriptor must be GiftDescriptorV1")
    files = _compile_files(root, descriptor)
    unsigned = {
        "schema": _SCHEMA,
        "classification": descriptor.classification,
        "generation": descriptor.generation,
        "parent_gift_digest": descriptor.parent_gift_digest,
        "run_id": descriptor.run_id,
        "commission_digest": descriptor.commission_digest,
        "event_chain_head": descriptor.event_chain_head,
        "replay_digest": descriptor.replay_digest,
        "operator_deck_digest": descriptor.operator_deck_digest,
        "media_mode": descriptor.media_mode,
        "files": [item.to_mapping() for item in files],
    }
    root_digest = contract_digest(_ROOT_KIND, unsigned)
    manifest = GiftManifestV1.from_mapping({**unsigned, "gift_root_digest": root_digest})
    encoded = canonical_json_bytes(manifest.to_mapping())
    temporary = root / f".{_MANIFEST_NAME}.tmp"
    _require(not temporary.exists(), "stale manifest staging file exists")
    try:
        with temporary.open("xb") as stream:
            stream.write(encoded)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, root / _MANIFEST_NAME)
        verification = verify_gift(root)
        _require(verification.verified, f"compiled gift did not verify: {verification.errors}")
    except Exception:
        if temporary.exists():
            temporary.unlink()
        if (root / _MANIFEST_NAME).exists():
            (root / _MANIFEST_NAME).unlink()
        raise
    return manifest


def verify_gift(root: Path) -> GiftVerification:
    """Verify canonical identity, exact inventory, and every declared gift byte."""

    gift_root_digest: str | None = None
    classification: str | None = None
    try:
        directory = _gift_root(root)
        initial, directories = _scan(directory)
        _require(_MANIFEST_NAME in initial, "gift manifest is missing")
        raw_manifest = _read_stable_bytes(directory / _MANIFEST_NAME)
        decoded = strict_json_loads(raw_manifest)
        _require(canonical_json_bytes(decoded) == raw_manifest, "gift manifest is not canonical JSON")
        manifest = GiftManifestV1.from_mapping(decoded)
        gift_root_digest = manifest.gift_root_digest
        classification = manifest.classification
        expected = {_MANIFEST_NAME, *(item.path for item in manifest.files)}
        _require(set(initial) == expected, f"gift inventory mismatch: {sorted(set(initial) ^ expected)}")
        _require(directories == _parents(expected - {_MANIFEST_NAME}), "gift directory inventory mismatch")
        observed_digests: set[str] = set()
        for item in manifest.files:
            raw = _read_stable_bytes(directory / item.path)
            observed = "sha256:" + hashlib.sha256(raw).hexdigest()
            _require(len(raw) == item.byte_count, f"gift byte count mismatch: {item.path}")
            _require(observed == item.sha256, f"gift file digest mismatch: {item.path}")
            _require(observed not in observed_digests, f"gift repeats content identity: {item.path}")
            observed_digests.add(observed)
        murder_manifest = directory / "murder" / "capsule-manifest.json"
        if murder_manifest.exists():
            _require((directory / "forge" / "verified-bundle.zip").is_file(), "Murder gift has no original Forge bundle")
            from .murder_capsule import verify_murder_capsule

            murder_files = {
                item.path: _read_stable_bytes(directory / item.path)
                for item in manifest.files
                if item.path.startswith("murder/")
            }
            murder = verify_murder_capsule(
                murder_files,
                original_bundle_bytes=_read_stable_bytes(directory / "forge" / "verified-bundle.zip"),
            )
            _require(murder.verified, f"Murder capsule did not verify: {murder.errors}")
            expected_classification = "ADMITTED_OPERATOR" if murder.classification == "HARMONY" else "SEALED_NEGATIVE"
            _require(manifest.classification == expected_classification, "gift classification does not match Murder capsule")
        final, final_directories = _scan(directory)
        _require(initial == final and directories == final_directories, "gift inventory changed during verification")
        return GiftVerification(True, gift_root_digest, classification, ())
    except (GiftManifestError, ContractCanonicalizationError, OSError) as exc:
        return GiftVerification(False, gift_root_digest, classification, (str(exc),))


__all__ = [
    "GiftDescriptorV1",
    "GiftFileV1",
    "GiftManifestError",
    "GiftManifestV1",
    "GiftVerification",
    "compile_gift",
    "verify_gift",
]
