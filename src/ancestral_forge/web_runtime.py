"""Stateless sealed-run projection for the public web instrument."""
from __future__ import annotations

import gzip
import hashlib
import json
import tempfile
from dataclasses import asdict, dataclass
from pathlib import Path

from .bundle import archive_run_bundle, compile_run_bundle, verify_run_bundle
from .instrumented import run_instrumented_experiment
from .run_contracts import FeedRequestV1


@dataclass(frozen=True)
class WebRunResult:
    response: dict[str, object]
    archive_bytes: bytes
    archive_sha256: str


def _read_json(path: Path) -> object:
    return json.loads(path.read_text(encoding="utf-8"))


def _read_jsonl(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as stream:
        return [json.loads(line) for line in stream]


def _bounded_trace(path: Path) -> list[dict]:
    """Keep the first and last executed pulse for each emitted event."""
    first: dict[str, dict] = {}
    last: dict[str, dict] = {}
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        for line in stream:
            row = json.loads(line)
            event_id = row.get("event_id")
            if not event_id:
                continue
            first.setdefault(event_id, row)
            last[event_id] = row
    rows: list[dict] = []
    for event_id, opening in first.items():
        rows.append(opening)
        closing = last[event_id]
        if closing["seq"] != opening["seq"]:
            rows.append(closing)
    return sorted(rows, key=lambda row: row["seq"])


def build_web_run(request: FeedRequestV1) -> WebRunResult:
    """Compute one complete run and return only sealed, self-verifying artifacts."""
    if not isinstance(request, FeedRequestV1):
        raise TypeError("request must be a FeedRequestV1")
    with tempfile.TemporaryDirectory(prefix="forge-web-runtime-") as directory:
        root = Path(directory)
        output = root / "run"
        run_instrumented_experiment(output, request, trace_enabled=True)
        bundle = asdict(compile_run_bundle(output))
        verification = asdict(verify_run_bundle(output))
        if not verification["valid"] or verification["errors"]:
            raise ValueError("completed web run did not pass independent bundle verification")

        source_inventory = _read_json(output / "observation" / "source-inventory.json")
        source_files = {
            entry["path"]: (output / "source" / entry["path"]).read_text(encoding="utf-8")
            for entry in source_inventory["files"]
        }
        receipts = _read_jsonl(output / "v1" / "receipts.jsonl")
        report = _read_json(output / "v1" / "experiment-report.json")
        claims = _read_json(output / "claims.json")
        replay_state = _read_json(output / "replay-state.json")
        commitments = _read_json(output / "observation" / "heldout-commitments.json")
        disclosure = _read_json(output / "observation" / "heldout-disclosure.json")
        trace_batch = _bounded_trace(output / "observation" / "trace.jsonl.gz")
        corpus = {
            "receipts": receipts,
            "report": report,
            "claims": claims,
            "replayState": replay_state,
            "sourceInventory": source_inventory,
            "sourceFiles": source_files,
            "heldoutCommitments": commitments,
            "heldoutDisclosure": disclosure,
            "traceBatch": trace_batch,
        }
        canonical_text = (output / "canonical-payload.json").read_text(encoding="utf-8")
        cue_map_text = (output / "cue-map.json").read_text(encoding="utf-8")
        claims_text = (output / "claims.json").read_text(encoding="utf-8")
        replay_text = (output / "replay-state.json").read_text(encoding="utf-8")
        events_text = (output / "observation" / "events.jsonl").read_text(encoding="utf-8")
        receipts_text = (output / "v1" / "receipts.jsonl").read_text(encoding="utf-8")
        inventory_text = (output / "observation" / "source-inventory.json").read_text(encoding="utf-8")
        evidence = {
            "corpus": corpus,
            "verification": verification,
            "canonicalPayload": json.loads(canonical_text),
            "canonicalPayloadText": canonical_text,
            "cueMap": json.loads(cue_map_text),
            "cueMapText": cue_map_text,
            "claimsArtifact": claims,
            "claimsArtifactText": claims_text,
            "replayStateText": replay_text,
            "eventsText": events_text,
            "receiptsText": receipts_text,
            "sourceInventoryArtifact": source_inventory,
            "sourceInventoryText": inventory_text,
        }
        archive = root / "verified-bundle.zip"
        archive_run_bundle(output, archive)
        archive_bytes = archive.read_bytes()
        run_id = bundle["run_id"]
        response = {
            "run_id": run_id,
            "request_digest": run_id.removeprefix("sha256:"),
            "request": asdict(request),
            "status": "SEALED",
            "events": _read_jsonl(output / "observation" / "events.jsonl"),
            "bundle": bundle,
            "evidence": evidence,
        }
        return WebRunResult(
            response=response,
            archive_bytes=archive_bytes,
            archive_sha256=hashlib.sha256(archive_bytes).hexdigest(),
        )
