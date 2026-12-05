"""Build an extracted, independently verifiable Forge specimen."""

from __future__ import annotations

import hashlib
import io
import json
import os
import shutil
import stat
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from .bundle import verify_run_bundle


_SCHEMA = "ancestral_program_forge_specimen_manifest/v1"
_PATH_MAP_SCHEMA = "ancestral_program_forge_specimen_path_map/v1"
_TEMPLATES = Path(__file__).with_name("specimen_templates")


def _json_bytes(value: object) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")


def _sha256(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def _safe_name(name: str) -> str:
    path = PurePosixPath(name)
    if (
        not name
        or name.startswith("/")
        or "\\" in name
        or path.is_absolute()
        or any(part in {"", ".", ".."} for part in path.parts)
    ):
        raise ValueError(f"unsafe archive path: {name!r}")
    return path.as_posix()


def _extract_bundle(archive_path: Path, destination: Path) -> Path:
    seen: set[str] = set()
    with zipfile.ZipFile(archive_path) as archive:
        for info in archive.infolist():
            name = _safe_name(info.filename.rstrip("/"))
            if name in seen:
                raise ValueError(f"duplicate archive path: {name}")
            seen.add(name)
            mode = info.external_attr >> 16
            if stat.S_ISLNK(mode):
                raise ValueError(f"archive symlink is forbidden: {name}")
            target = destination / name
            if info.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.read(info))
    return destination


def _copy_tree(source: Path, destination: Path) -> None:
    if source.is_symlink() or not source.is_dir():
        raise ValueError("sealed bundle must be a real directory")
    for path in sorted(source.rglob("*")):
        relative = path.relative_to(source)
        target = destination / relative
        if path.is_symlink():
            raise ValueError(f"sealed bundle contains a symlink: {relative.as_posix()}")
        if path.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        elif path.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
        else:
            raise ValueError(f"sealed bundle contains a non-regular entry: {relative.as_posix()}")


def _copy_file(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(source.read_bytes())


def _write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text.rstrip() + "\n", encoding="utf-8", newline="\n")


def _portable_path(path: str) -> str:
    fixed = {
        "claims.json": "CLAIMS.json",
        "compat/experiment-report.v1.json": "reports/compatibility-report.json",
        "observation/events.jsonl": "events.jsonl",
        "observation/heldout-commitments.json": "reports/heldout-commitments.json",
        "observation/heldout-disclosure.json": "reports/heldout-disclosure.json",
        "observation/source-inventory.json": "reports/source-inventory.json",
        "observation/trace.jsonl.gz": "trace.jsonl.gz",
        "research/launch-study-v1.json": "EXPERIMENT.json",
        "v1/experiment-report.json": "reports/experiment-report.json",
        "v1/manifest.json": "receipts/v1-manifest.json",
        "v1/receipts.jsonl": "receipts/receipts.jsonl",
    }
    if path in fixed:
        return fixed[path]
    if path.startswith("v1/") and path.endswith(".sqlite3"):
        return "reports/sqlite/" + path.removeprefix("v1/")
    return path


def _role(path: str) -> str:
    if path == "CLAIMS.json" or path.endswith("/claims.json"):
        return "claims"
    if path == "EXPERIMENT.json" or "launch-study" in path:
        return "experiment"
    if path.endswith("verify.py"):
        return "verifier"
    if path.startswith("tests/"):
        return "harness"
    if path.startswith("prompts/"):
        return "ai-handoff" if "COLD_AI" in path else "human-guide"
    if path.endswith("events.jsonl"):
        return "event"
    if path.endswith("receipts.jsonl"):
        return "receipt"
    if path.endswith("cue-map.json"):
        return "cue-map"
    if path.endswith("replay-state.json"):
        return "replay"
    if path.endswith("trace.jsonl.gz"):
        return "trace"
    if path.startswith("source/") or "/source/" in path:
        return "source"
    if path.startswith("schemas/") or "/schemas/" in path:
        return "schema"
    if path.endswith(".sqlite3"):
        return "semantic-store"
    if path.endswith("MANIFEST.json") or path.endswith("run-bundle.json"):
        return "source-seal"
    if path.endswith("LIMITATIONS.md"):
        return "limitations"
    return "evidence"


def _deterministic_zip(root: Path) -> bytes:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for path in sorted(item for item in root.rglob("*") if item.is_file()):
            relative = path.relative_to(root).as_posix()
            info = zipfile.ZipInfo(relative, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, path.read_bytes())
    return stream.getvalue()


@dataclass(frozen=True, slots=True)
class SpecimenArtifact:
    run_id: str
    specimen_root_digest: str
    archive_bytes: bytes
    archive_sha256: str
    filename: str


def _assemble(bundle: Path, root: Path) -> tuple[str, str]:
    verification = verify_run_bundle(bundle)
    if not verification.valid:
        raise ValueError("sealed input bundle failed verification: " + "; ".join(verification.errors))
    run_manifest = json.loads((bundle / "run-bundle.json").read_text(encoding="utf-8"))
    run_id = run_manifest["run_id"]

    path_map = {entry["path"]: _portable_path(entry["path"]) for entry in run_manifest["files"]}
    if len(set(path_map.values())) != len(path_map):
        raise ValueError("portable specimen path mapping collides")
    for source, destination in sorted(path_map.items()):
        _copy_file(bundle / source, root / destination)
    _copy_file(bundle / "run-bundle.json", root / "run-bundle.json")
    (root / "PATH_MAP.json").write_bytes(
        _json_bytes({"schema": _PATH_MAP_SCHEMA, "paths": path_map}) + b"\n"
    )

    _copy_tree(_TEMPLATES / "verifier", root / "verifier")
    _copy_tree(_TEMPLATES / "tests", root / "tests")
    _copy_tree(_TEMPLATES / "prompts", root / "prompts")

    _write_text(
        root / "README.md",
        f"""# Living Ancestral Forge portable specimen

Run: `{run_id}`

This extracted directory is the authoritative object. The ZIP is transport only.

Verify before interpreting:

```sh
python3 verifier/verify.py .
python3 -m unittest discover -s tests -v
```

`MANIFEST.json` inventories every shipped file. `PATH_MAP.json` maps every original sealed-run path to its one authoritative portable location without duplicating evidence bytes. Start with `prompts/VERIFY_BEFORE_INTERPRETING.md`. An AI handoff starts with `prompts/COLD_AI_HANDOFF.md`.
""",
    )
    _write_text(
        root / "LIMITATIONS.md",
        """# Evidence limits

- This specimen proves integrity and internal consistency for the named sealed run.
- It does not prove origin authenticity beyond the included source and receipt custody.
- It does not stand in for the preregistered 33-seed aggregate study.
- The cold-AI prompt is an evaluation protocol; inclusion does not claim that two independent models have passed it.
- Media is presentation-only and optional. Its absence cannot change verification, replay, evidence, or experimental results.
- CPython 3.12 on macOS 13+ and Ubuntu 22.04+ is the declared portable-verifier target. Other environments are unverified.
""",
    )

    files = []
    for path in sorted(item for item in root.rglob("*") if item.is_file()):
        relative = path.relative_to(root).as_posix()
        if relative == "MANIFEST.json":
            continue
        raw = path.read_bytes()
        files.append({"path": relative, "role": _role(relative), "sha256": _sha256(raw), "size_bytes": len(raw)})
    unsigned = {
        "schema": _SCHEMA,
        "run_id": run_id,
        "source_bundle": {
            "canonical_payload_sha256": run_manifest["canonical_payload_sha256"],
            "event_chain_head": run_manifest["event_chain_head"],
            "replay_checksum": run_manifest["replay_checksum"],
            "trace_chain_head": run_manifest["trace_chain_head"],
        },
        "files": files,
    }
    root_digest = _sha256(_json_bytes(unsigned))
    manifest = dict(unsigned, specimen_root_digest=root_digest)
    (root / "MANIFEST.json").write_bytes(_json_bytes(manifest) + b"\n")
    return run_id, root_digest


def build_specimen(run_bundle: Path, destination: Path) -> SpecimenArtifact:
    """Build a deterministic extracted specimen and its convenience ZIP transport."""

    source = Path(run_bundle).absolute()
    target = Path(destination).absolute()
    if target.is_symlink() or (target.exists() and (not target.is_dir() or any(target.iterdir()))):
        raise FileExistsError(f"specimen destination must be empty: {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent, prefix=".forge-specimen-") as temporary:
        stage = Path(temporary) / "specimen"
        stage.mkdir()
        if source.is_file():
            extracted = Path(temporary) / "bundle"
            extracted.mkdir()
            bundle = _extract_bundle(source, extracted)
        else:
            bundle = source
        run_id, root_digest = _assemble(bundle, stage)
        archive_bytes = _deterministic_zip(stage)
        if target.exists():
            target.rmdir()
        os.replace(stage, target)
    return SpecimenArtifact(
        run_id=run_id,
        specimen_root_digest=root_digest,
        archive_bytes=archive_bytes,
        archive_sha256=_sha256(archive_bytes),
        filename=f"forge-specimen-{run_id[7:19]}.zip",
    )
