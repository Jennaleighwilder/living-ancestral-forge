#!/usr/bin/env python3
"""Standard-library verifier for an extracted Living Ancestral Forge specimen."""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import re
import sqlite3
import stat
import sys
from pathlib import Path, PurePosixPath


SPECIMEN_SCHEMA = "ancestral_program_forge_specimen_manifest/v1"
PATH_MAP_SCHEMA = "ancestral_program_forge_specimen_path_map/v1"
GENESIS = "0" * 64
HEX = re.compile(r"^[0-9a-f]{64}$")
DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")
EVENT_FIELDS = {
    "schema", "run_id", "seq", "event_type", "caused_by", "source_ref",
    "evidence_refs", "payload", "event_id", "prev_hash", "event_hash",
}


class DuplicateKey(ValueError):
    pass


def _object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise DuplicateKey(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def _canonical(value: object) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")


def _digest(value: object) -> str:
    return hashlib.sha256(_canonical(value)).hexdigest()


def _sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def _json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_object)


def _jsonl(path: Path):
    rows = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line:
            raise ValueError(f"{path.name} has an empty line at {number}")
        rows.append(json.loads(line, object_pairs_hook=_object))
    return rows


def _safe(path: str) -> bool:
    candidate = PurePosixPath(path)
    return bool(path) and not path.startswith("/") and "\\" not in path and not candidate.is_absolute() and all(
        part not in {"", ".", ".."} for part in candidate.parts
    )


def _scan(root: Path, errors: list[str]) -> dict[str, Path]:
    found = {}
    for directory, names, files in os.walk(root, topdown=True, followlinks=False):
        base = Path(directory)
        kept = []
        for name in names:
            path = base / name
            mode = path.lstat().st_mode
            relative = path.relative_to(root).as_posix()
            if stat.S_ISLNK(mode):
                errors.append(f"symlink directory forbidden: {relative}")
            elif not stat.S_ISDIR(mode):
                errors.append(f"non-directory entry forbidden: {relative}")
            else:
                kept.append(name)
        names[:] = kept
        for name in files:
            path = base / name
            relative = path.relative_to(root).as_posix()
            mode = path.lstat().st_mode
            if stat.S_ISLNK(mode):
                errors.append(f"symlink file forbidden: {relative}")
            elif not stat.S_ISREG(mode):
                errors.append(f"non-regular file forbidden: {relative}")
            elif not _safe(relative):
                errors.append(f"unsafe specimen path: {relative}")
            elif relative in found:
                errors.append(f"duplicate specimen path: {relative}")
            else:
                found[relative] = path
    return found


def _manifest(root: Path, files: dict[str, Path], errors: list[str]):
    try:
        manifest = _json(root / "MANIFEST.json")
    except Exception as exc:
        errors.append(f"MANIFEST.json unreadable: {exc}")
        return None
    if set(manifest) != {"schema", "run_id", "source_bundle", "files", "specimen_root_digest"}:
        errors.append("MANIFEST.json fields differ")
        return None
    if manifest["schema"] != SPECIMEN_SCHEMA or not DIGEST.fullmatch(str(manifest["run_id"])):
        errors.append("MANIFEST.json identity is invalid")
    entries = manifest.get("files")
    if not isinstance(entries, list):
        errors.append("MANIFEST.json files must be an array")
        return None
    declared = {}
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict) or set(entry) != {"path", "role", "sha256", "size_bytes"}:
            errors.append(f"manifest file {index} fields differ")
            continue
        path = entry.get("path")
        if not isinstance(path, str) or not _safe(path):
            errors.append(f"unsafe manifest path: {path!r}")
            continue
        if path in declared:
            errors.append(f"duplicate manifest path: {path}")
            continue
        declared[path] = entry
    if list(declared) != sorted(declared):
        errors.append("manifest paths are not sorted")
    observed = set(files) - {"MANIFEST.json"}
    if set(declared) != observed:
        errors.append(
            f"manifest membership differs; missing={sorted(observed-set(declared))}, extra={sorted(set(declared)-observed)}"
        )
    for relative, entry in declared.items():
        path = files.get(relative)
        if path is None:
            continue
        raw = path.read_bytes()
        if entry.get("sha256") != _sha(raw):
            errors.append(f"inventory digest mismatch: {relative}")
        if entry.get("size_bytes") != len(raw):
            errors.append(f"inventory byte count mismatch: {relative}")
        role = entry.get("role")
        if not isinstance(role, str) or re.fullmatch(r"[a-z][a-z0-9-]*", role) is None:
            errors.append(f"inventory role invalid: {relative}")
    unsigned = {key: value for key, value in manifest.items() if key != "specimen_root_digest"}
    if manifest.get("specimen_root_digest") != _digest(unsigned):
        errors.append("specimen root digest mismatch")
    return manifest


def _bundle_inventory(root: Path, errors: list[str]):
    try:
        seal = _json(root / "run-bundle.json")
        mapping = _json(root / "PATH_MAP.json")
    except Exception as exc:
        errors.append(f"bundle seal or path map unreadable: {exc}")
        return None, None
    if not isinstance(mapping, dict) or set(mapping) != {"schema", "paths"} or mapping.get("schema") != PATH_MAP_SCHEMA:
        errors.append("portable path map fields differ")
        return seal, None
    paths = mapping.get("paths")
    if not isinstance(paths, dict):
        errors.append("portable path map must be an object")
        return seal, None
    entries = seal.get("files")
    if not isinstance(entries, list):
        errors.append("bundle inventory must be an array")
        return seal, None
    declared = {}
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != {"path", "role", "sha256", "size_bytes"}:
            errors.append("bundle inventory entry fields differ")
            continue
        name = entry.get("path")
        if not isinstance(name, str) or not _safe(name) or name in declared:
            errors.append(f"unsafe or duplicate bundle inventory path: {name!r}")
            continue
        declared[name] = entry
    if set(paths) != set(declared):
        errors.append("portable path map does not cover the sealed bundle")
    destinations = list(paths.values()) if isinstance(paths, dict) else []
    if any(not isinstance(path, str) or not _safe(path) for path in destinations):
        errors.append("portable path map contains an unsafe destination")
    if len(destinations) != len(set(destinations)):
        errors.append("portable path map repeats a destination")
    for name, entry in declared.items():
        destination = paths.get(name)
        path = root / destination if isinstance(destination, str) and _safe(destination) else root / "__missing__"
        if not path.is_file():
            errors.append(f"sealed bundle file is absent: {name}")
            continue
        raw = path.read_bytes()
        if entry.get("sha256") != _sha(raw) or entry.get("size_bytes") != len(raw):
            errors.append(f"sealed bundle inventory mismatch: {name}")
    return seal, paths


def _portable_contract(paths: dict[str, str], errors: list[str]) -> None:
    expected = {
        "claims.json": "CLAIMS.json",
        "research/launch-study-v1.json": "EXPERIMENT.json",
        "observation/events.jsonl": "events.jsonl",
        "observation/trace.jsonl.gz": "trace.jsonl.gz",
        "v1/receipts.jsonl": "receipts/receipts.jsonl",
        "v1/manifest.json": "receipts/v1-manifest.json",
        "v1/experiment-report.json": "reports/experiment-report.json",
        "compat/experiment-report.v1.json": "reports/compatibility-report.json",
        "observation/source-inventory.json": "reports/source-inventory.json",
    }
    for source, destination in expected.items():
        if paths.get(source) != destination:
            errors.append(f"portable path contract differs: {source}")


def _events(root: Path, errors: list[str]):
    try:
        rows = _jsonl(root / "events.jsonl")
    except Exception as exc:
        errors.append(f"event stream unreadable: {exc}")
        return [], set()
    previous = GENESIS
    seen = set()
    run_id = None
    for seq, row in enumerate(rows):
        if not isinstance(row, dict) or set(row) != EVENT_FIELDS:
            errors.append(f"event {seq} fields differ")
            continue
        if row.get("schema") != "ancestral_program_forge_event/v1" or row.get("seq") != seq:
            errors.append(f"event {seq} schema or sequence mismatch")
        if seq == 0:
            run_id = row.get("run_id")
            if row.get("event_type") != "run.opened" or row.get("caused_by") is not None:
                errors.append("event chain must begin with run.opened")
        elif row.get("caused_by") not in seen:
            errors.append(f"event {seq} has an unknown cause")
        if row.get("run_id") != run_id or row.get("prev_hash") != previous:
            errors.append(f"event {seq} chain link mismatch")
        body = {key: value for key, value in row.items() if key not in {"event_id", "prev_hash", "event_hash"}}
        event_id = "sha256:" + _digest(body)
        event_hash = _digest(dict(body, event_id=event_id, prev_hash=previous))
        if row.get("event_id") != event_id or row.get("event_hash") != event_hash or event_id in seen:
            errors.append(f"event {seq} identity mismatch")
        source = row.get("source_ref")
        if not isinstance(source, dict):
            errors.append(f"event {seq} source reference missing")
        previous = event_hash
        seen.add(event_id)
    return rows, seen


def _receipts(root: Path, errors: list[str]):
    try:
        rows = _jsonl(root / "receipts" / "receipts.jsonl")
    except Exception as exc:
        errors.append(f"receipt stream unreadable: {exc}")
        return [], set(), GENESIS
    previous = GENESIS
    hashes = set()
    prepared = {}
    terminal = set()
    for seq, row in enumerate(rows):
        if not isinstance(row, dict) or set(row) != {"seq", "prev_hash", "payload", "entry_hash"}:
            errors.append(f"receipt {seq} fields differ")
            continue
        body = {"seq": seq, "prev_hash": previous, "payload": row.get("payload")}
        expected = _digest(body)
        if row.get("seq") != seq or row.get("prev_hash") != previous or row.get("entry_hash") != expected:
            errors.append(f"receipt {seq} chain mismatch")
        payload = row.get("payload")
        if isinstance(payload, dict) and payload.get("admission_state") == "PREPARED":
            prepared[expected] = payload
        elif isinstance(payload, dict) and payload.get("admission_state") in {"COMMITTED", "ABORTED"}:
            reference = payload.get("prepared_receipt_hash")
            if reference not in prepared or reference in terminal:
                errors.append(f"receipt {seq} terminal admission relationship is invalid")
            else:
                original = prepared[reference]
                for field in ("trial_id", "child_id", "lineage_sha256", "status"):
                    if payload.get(field) != original.get(field):
                        errors.append(f"receipt {seq} terminal admission differs in {field}")
                terminal.add(reference)
        else:
            errors.append(f"receipt {seq} payload schema is invalid")
        hashes.add(expected)
        previous = expected
    if set(prepared) != terminal:
        errors.append("receipt PREPARED/terminal coverage differs")
    return rows, hashes, previous


def _semantic_seal(final_event: dict) -> dict:
    body = {key: value for key, value in final_event.items() if key not in {"event_id", "prev_hash", "event_hash"}}
    body["schema"] = "ancestral_program_forge_semantic_seal/v1"
    body["event_type"] = "manifest.sealed"
    body["payload"] = {"receipt_chain_head": final_event["payload"]["receipt_chain_head"]}
    event_id = "sha256:" + _digest(body)
    return dict(body, event_id=event_id, prev_hash=final_event["prev_hash"], event_hash=_digest(dict(body, event_id=event_id, prev_hash=final_event["prev_hash"])))


def _sources(root: Path, events: list[dict], errors: list[str]):
    try:
        inventory = _json(root / "reports" / "source-inventory.json")
    except Exception as exc:
        errors.append(f"source inventory unreadable: {exc}")
        return {}, None
    sources = {}
    for entry in inventory.get("files", []):
        if not isinstance(entry, dict):
            errors.append("source inventory entry is not an object")
            continue
        relative = entry.get("path")
        if not isinstance(relative, str) or not _safe(relative) or relative in sources:
            errors.append(f"unsafe or duplicate source path: {relative!r}")
            continue
        path = root / "source" / relative
        try:
            raw = path.read_bytes()
            if entry.get("file_sha256") != _sha(raw) or entry.get("size_bytes") != len(raw):
                errors.append(f"source inventory digest differs: {relative}")
            if entry.get("line_count") != len(raw.decode("utf-8").splitlines()):
                errors.append(f"source line count differs: {relative}")
            sources[relative] = entry
        except Exception as exc:
            errors.append(f"source closure missing: {relative}: {exc}")
    for row in events:
        source = row.get("source_ref")
        if not isinstance(source, dict):
            continue
        entry = sources.get(source.get("path"))
        if entry is None or source.get("file_sha256") != entry.get("file_sha256"):
            errors.append(f"event source closure differs: {row.get('event_id')}")
            continue
        start, end = source.get("start_line"), source.get("end_line")
        if type(start) is not int or type(end) is not int or not 1 <= start <= end <= entry["line_count"]:
            errors.append(f"event source span is invalid: {row.get('event_id')}")
    return sources, inventory.get("trace_anchor")


def _trace(root: Path, anchor: object, seal: dict, errors: list[str]) -> None:
    if not isinstance(anchor, dict):
        errors.append("trace anchor missing")
        return
    path = root / "trace.jsonl.gz"
    raw = path.read_bytes()
    if _sha(raw) != anchor.get("gzip_sha256"):
        errors.append("trace gzip digest mismatch")
    previous = GENESIS
    digest = hashlib.sha256()
    count = 0
    try:
        with gzip.open(path, "rb") as stream:
            for line in stream:
                digest.update(line)
                row = json.loads(line, object_pairs_hook=_object)
                recorded = row.get("trace_hash")
                body = dict(row)
                body.pop("trace_hash", None)
                expected = _digest(body)
                if row.get("seq") != count or row.get("prev_hash") != previous or recorded != expected:
                    errors.append(f"trace chain mismatch at record {count}")
                    break
                if row.get("run_id") != seal.get("run_id"):
                    errors.append(f"trace run differs at record {count}")
                    break
                previous = expected
                count += 1
    except Exception as exc:
        errors.append(f"trace stream unreadable: {exc}")
        return
    if count != anchor.get("record_count") or previous != anchor.get("final_head"):
        errors.append("trace count or final head mismatch")
    if digest.hexdigest() != anchor.get("jsonl_sha256"):
        errors.append("trace JSONL digest mismatch")


def _claims(label: str, claims: object, event_ids: set[str], receipt_hashes: set[str], sources: dict, errors: list[str]) -> None:
    if not isinstance(claims, dict) or not isinstance(claims.get("claims"), list):
        errors.append(f"{label} claims are invalid")
        return
    seen = set()
    for index, claim in enumerate(claims["claims"]):
        claim_id = claim.get("claim_id") if isinstance(claim, dict) else None
        if not isinstance(claim_id, str) or claim_id in seen:
            errors.append(f"{label} claim identity invalid at {index}")
            continue
        seen.add(claim_id)
        if claim.get("status") not in {"SUPPORTED", "COUNTEREVIDENCE", "WITHHELD", "OUT_OF_SCOPE"}:
            errors.append(f"{label} claim status invalid: {claim_id}")
        for event_id in claim.get("event_ids", []):
            if event_id not in event_ids:
                errors.append(f"{label} claim event is absent: {claim_id} -> {event_id}")
        for receipt in claim.get("supporting_receipts", []) + claim.get("contradicting_receipts", []):
            if receipt not in receipt_hashes:
                errors.append(f"{label} claim receipt is absent: {claim_id} -> {receipt}")
        source = claim.get("analysis_source")
        entry = sources.get(source.get("path")) if isinstance(source, dict) else None
        if entry is None or source.get("file_sha256") != entry.get("file_sha256"):
            errors.append(f"{label} claim source is absent: {claim_id}")


def _sqlite(root: Path, canonical: dict, errors: list[str]) -> None:
    expected_all = canonical.get("payload", {}).get("sqlite")
    if not isinstance(expected_all, dict):
        errors.append("canonical SQLite semantic export is absent")
        return
    for arm, expected_tables in expected_all.items():
        database = root / "reports" / "sqlite" / f"{arm}-library.sqlite3"
        try:
            connection = sqlite3.connect(f"file:{database}?mode=ro", uri=True)
            try:
                connection.row_factory = sqlite3.Row
                tables = [row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
                if set(tables) != set(expected_tables):
                    errors.append(f"SQLite semantic export tables differ for {arm}")
                    continue
                observed = {}
                for table in tables:
                    if table not in {"outcomes", "lineage_edges"}:
                        errors.append(f"SQLite unexpected table for {arm}: {table}")
                        continue
                    rows = [dict(row) for row in connection.execute(f'SELECT * FROM "{table}"')]
                    observed[table] = sorted(rows, key=_canonical)
                expected = {name: sorted(rows, key=_canonical) for name, rows in expected_tables.items()}
                if _canonical(observed) != _canonical(expected):
                    errors.append(f"SQLite semantic export differs for {arm}")
            finally:
                connection.close()
        except (OSError, sqlite3.Error, TypeError, ValueError) as exc:
            errors.append(f"SQLite semantic export unreadable for {arm}: {exc}")


def _semantics(root: Path, manifest: dict, seal: dict, errors: list[str]) -> dict:
    rows, event_ids = _events(root, errors)
    receipts, receipt_hashes, receipt_head = _receipts(root, errors)
    if not rows:
        return {}
    run_id = rows[0].get("run_id")
    if seal.get("run_id") != run_id or manifest.get("run_id") != run_id:
        errors.append("run identity differs across specimen seals")
    if seal.get("event_chain_head") != rows[-1].get("event_hash"):
        errors.append("run bundle event head differs")
    final = rows[-1]
    if final.get("event_type") != "manifest.sealed" or final.get("payload", {}).get("receipt_chain_head") != receipt_head:
        errors.append("terminal manifest/receipt relationship differs")
    semantic = _semantic_seal(final)
    replay = _json(root / "replay-state.json")
    replay_body = {key: value for key, value in replay.items() if key != "checksum"}
    if replay.get("checksum") != _digest(replay_body):
        errors.append("replay checksum does not reconstruct")
    if replay.get("event_count") != len(rows) or replay.get("event_chain_head") != semantic["event_hash"]:
        errors.append("replay event relationship differs")
    if replay.get("receipt_chain_head") != receipt_head or replay.get("run_id") != run_id:
        errors.append("replay receipt/run relationship differs")
    if seal.get("replay_checksum") != replay.get("checksum"):
        errors.append("run bundle replay checksum differs")

    canonical = _json(root / "canonical-payload.json")
    payload = canonical.get("payload")
    if not isinstance(payload, dict) or canonical.get("payload_sha256") != _digest(payload):
        errors.append("canonical payload digest differs")
        payload = {}
    if seal.get("canonical_payload_sha256") != canonical.get("payload_sha256"):
        errors.append("run bundle canonical payload digest differs")
    if payload.get("run_id") != run_id or payload.get("events") != rows[:-1] or payload.get("semantic_seal") != semantic:
        errors.append("canonical event/semantic-seal relationship differs")
    if payload.get("receipts") != receipts or payload.get("replay_state") != replay:
        errors.append("canonical receipt/replay relationship differs")

    sources, trace_anchor = _sources(root, rows, errors)
    _trace(root, trace_anchor, seal, errors)
    if seal.get("trace_chain_head") != (trace_anchor or {}).get("final_head"):
        errors.append("run bundle trace head differs")

    top_claims = _json(root / "CLAIMS.json")
    _claims("sealed", top_claims, event_ids, receipt_hashes, sources, errors)
    canonical_claims = payload.get("claims", {})
    semantic_ids = (event_ids - {final.get("event_id")}) | {semantic["event_id"]}
    _claims("canonical", canonical_claims, semantic_ids, receipt_hashes, sources, errors)

    cues = _json(root / "cue-map.json")
    if payload.get("cue_map") != cues:
        errors.append("canonical cue map differs")
    cue_entries = cues.get("entries", {}) if isinstance(cues, dict) else {}
    for event_type in {row.get("event_type") for row in rows}:
        if event_type not in cue_entries:
            errors.append(f"cue authority absent for event type: {event_type}")

    experiment = _json(root / "EXPERIMENT.json")
    if payload.get("registration") != experiment or payload.get("registration_sha256") != _digest(experiment):
        errors.append("experiment registration relationship differs")
    if payload.get("report") != _json(root / "reports" / "experiment-report.json"):
        errors.append("experiment report relationship differs")
    if payload.get("compatibility_report") != _json(root / "reports" / "compatibility-report.json"):
        errors.append("compatibility report relationship differs")

    v1_manifest = _json(root / "receipts" / "v1-manifest.json")
    for name, expected in v1_manifest.get("files", {}).items():
        path = (
            root / "reports" / "sqlite" / name
            if name.endswith(".sqlite3")
            else root / "reports" / "experiment-report.json"
            if name == "experiment-report.json"
            else root / "receipts" / "receipts.jsonl"
            if name == "receipts.jsonl"
            else root / "__missing__"
        )
        if not path.is_file() or _sha(path.read_bytes()) != expected:
            errors.append(f"V1 manifest inventory differs: {name}")
    if final.get("payload", {}).get("manifest_sha256") != _sha((root / "receipts" / "v1-manifest.json").read_bytes()):
        errors.append("manifest.sealed physical identity differs")

    _sqlite(root, canonical, errors)
    source_binding = manifest.get("source_bundle", {})
    for key in ("canonical_payload_sha256", "event_chain_head", "replay_checksum", "trace_chain_head"):
        if source_binding.get(key) != seal.get(key):
            errors.append(f"outer/source bundle binding differs: {key}")
    return {
        "run_id": run_id,
        "event_count": len(rows),
        "receipt_count": len(receipts),
        "claim_count": len(top_claims.get("claims", [])),
        "replay_checksum": replay.get("checksum"),
    }


def verify(root: Path) -> dict:
    root = Path(root).absolute()
    errors: list[str] = []
    if root.is_symlink() or not root.is_dir():
        errors.append("specimen root must be a real directory")
        return {"status": "REJECTED", "errors": errors}
    files = _scan(root, errors)
    manifest = _manifest(root, files, errors)
    if errors or manifest is None:
        return {"status": "REJECTED", "errors": errors}
    seal, paths = _bundle_inventory(root, errors)
    if paths is not None:
        _portable_contract(paths, errors)
    if errors or seal is None or paths is None:
        return {"status": "REJECTED", "errors": errors, "specimen_root_digest": manifest.get("specimen_root_digest")}
    details = _semantics(root, manifest, seal, errors)
    return {
        "status": "VERIFIED" if not errors else "REJECTED",
        "errors": errors,
        "specimen_root_digest": manifest.get("specimen_root_digest"),
        **details,
    }


def main(argv: list[str]) -> int:
    root = Path(argv[1]) if len(argv) == 2 else Path(".")
    try:
        result = verify(root)
    except Exception as exc:
        result = {"status": "REJECTED", "errors": [f"verifier failure: {type(exc).__name__}: {exc}"]}
    print(json.dumps(result, sort_keys=True, separators=(",", ":"), ensure_ascii=False))
    return 0 if result.get("status") == "VERIFIED" else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
