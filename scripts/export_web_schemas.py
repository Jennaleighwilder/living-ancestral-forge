#!/usr/bin/env python3
"""Generate browser validators and literal fixtures from Phase A authority."""
from __future__ import annotations

import argparse
import copy
import gzip
import json
import sys
import tempfile
from dataclasses import asdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
WEB_SCHEMAS = ROOT / "web" / "src" / "lib" / "schemas"
FORGE_OUTPUT = WEB_SCHEMAS / "forge.ts"
FIXTURE_OUTPUT = WEB_SCHEMAS / "fixtures.ts"
REPLAY_SCHEMA_OUTPUT = ROOT / "schemas" / "replay-state-v1.schema.json"
REFERENCE_ARCHIVE_OUTPUT = ROOT / "web" / "public" / "reference" / "seed-33-forge-bundle.zip"


def _canonical(value: object) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _pretty(value: object) -> str:
    return json.dumps(value, sort_keys=True, indent=2, ensure_ascii=False)


def _schema(name: str) -> dict:
    return json.loads((ROOT / "schemas" / name).read_text(encoding="utf-8"))


def _infer_schema(value: object, *, field_name: str = "") -> dict:
    if value is None:
        return {"type": "null"}
    if isinstance(value, bool):
        return {"type": "boolean"}
    if isinstance(value, int):
        return {"type": "integer"}
    if isinstance(value, float):
        return {"type": "number"}
    if isinstance(value, str):
        if field_name == "schema":
            return {"const": value}
        if field_name == "run_id":
            return {"type": "string", "pattern": r"^sha256:[0-9a-f]{64}$"}
        if field_name.endswith(("sha256", "_hash", "_head", "checksum")):
            return {"type": "string", "pattern": r"^[0-9a-f]{64}$"}
        return {"type": "string"}
    if isinstance(value, list):
        if not value:
            return {"type": "array", "items": {}}
        item = _infer_schema(value[0], field_name=field_name)
        for entry in value[1:]:
            item = _merge_schema(item, _infer_schema(entry, field_name=field_name))
        return {"type": "array", "items": item}
    if isinstance(value, dict):
        return {
            "type": "object",
            "properties": {
                key: _infer_schema(entry, field_name=key) for key, entry in sorted(value.items())
            },
            "required": sorted(value),
            "additionalProperties": False,
        }
    raise TypeError(f"unsupported fixture value: {type(value).__name__}")


def _flatten_variants(schema: dict) -> list[dict]:
    return copy.deepcopy(schema.get("anyOf", [schema]))


def _merge_schema(left: dict, right: dict) -> dict:
    if left == right:
        return left
    if left.get("type") == right.get("type") == "object":
        left_props = left.get("properties", {})
        right_props = right.get("properties", {})
        properties = {}
        for key in sorted(left_props.keys() | right_props.keys()):
            if key in left_props and key in right_props:
                properties[key] = _merge_schema(left_props[key], right_props[key])
            else:
                properties[key] = copy.deepcopy(left_props.get(key, right_props.get(key)))
        return {
            "type": "object",
            "properties": properties,
            "required": sorted(set(left.get("required", ())) & set(right.get("required", ()))),
            "additionalProperties": False,
        }
    variants = _flatten_variants(left) + _flatten_variants(right)
    unique = []
    seen = set()
    for variant in variants:
        marker = _canonical(variant)
        if marker not in seen:
            seen.add(marker)
            unique.append(variant)
    return {"anyOf": unique}


def _replay_contract(replay: dict, event_schema: dict) -> dict:
    """Materialize the explicit Phase A V1 replay domains and numeric bounds."""
    schema = _infer_schema(replay)
    schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
    schema["title"] = "ReplayStateV1"
    properties = schema["properties"]
    properties["request"] = {
        "type": "object",
        "properties": {
            "seed": copy.deepcopy(event_schema["$defs"]["payloadTypes"]["seed"]),
            "narrative_focus": copy.deepcopy(event_schema["$defs"]["payloadTypes"]["strategy"]),
        },
        "required": ["seed", "narrative_focus"],
        "additionalProperties": False,
    }
    properties["event_count"]["minimum"] = 1
    ranking = properties["rankings"]["items"]["properties"]
    ranking["arm"] = {"enum": ["training", "fixed", "random", "lineage"]}
    ranking["strategy"] = {"enum": ["fixed", "random", "lineage"]}
    trial = properties["trials"]["items"]["properties"]
    trial["arm"] = {"enum": ["training", "fixed", "random", "lineage"]}
    trial["status"] = {"enum": ["SCAR", "GOLD"]}
    for key in ("hidden_passed_count", "hidden_total"):
        trial[key]["minimum"] = 0
    return schema


def _event_float_paths(schema: dict) -> dict[str, list[str]]:
    def resolve(node: dict) -> dict:
        reference = node.get("$ref")
        if not reference:
            return node
        target = schema
        for part in reference.removeprefix("#/").split("/"):
            target = target[part]
        return target

    def collect(node: dict, path: str) -> set[str]:
        node = resolve(node)
        result: set[str] = set()
        types = node.get("type")
        if types == "number" or isinstance(types, list) and "number" in types:
            result.add(path)
        for variant in node.get("anyOf", ()):
            result.update(collect(variant, path))
        if node.get("type") == "object":
            for key, child in node.get("properties", {}).items():
                result.update(collect(child, f"{path}.{key}" if path else key))
        if node.get("type") == "array" and node.get("items"):
            result.update(collect(node["items"], f"{path}[]"))
        return result

    mapping = {kind: [] for kind in schema["properties"]["event_type"]["enum"]}
    for branch in schema.get("allOf", ()):
        kind = branch.get("if", {}).get("properties", {}).get("event_type", {}).get("const")
        payload = branch.get("then", {}).get("properties", {}).get("payload")
        if kind and payload:
            mapping[kind] = sorted(collect(payload, "payload"))
    return mapping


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


def _python_fixture() -> dict[str, object]:
    sys.path.insert(0, str(ROOT / "src"))
    from ancestral_forge.bundle import archive_run_bundle, compile_run_bundle, verify_run_bundle
    from ancestral_forge.instrumented import run_instrumented_experiment
    from ancestral_forge.run_contracts import FeedRequestV1

    with tempfile.TemporaryDirectory(prefix="forge-web-schema-") as directory:
        output = Path(directory) / "seed-33"
        run_instrumented_experiment(output, FeedRequestV1(33, "lineage"), trace_enabled=True)
        bundle = asdict(compile_run_bundle(output))
        verification = asdict(verify_run_bundle(output))
        source_inventory = _read_json(output / "observation" / "source-inventory.json")
        source_files = {
            entry["path"]: (output / "source" / entry["path"]).read_text(encoding="utf-8")
            for entry in source_inventory["files"]
        }
        archive = Path(directory) / "seed-33-forge-bundle.zip"
        archive_run_bundle(output, archive)
        evidence = {
            "receipts": _read_jsonl(output / "v1" / "receipts.jsonl"),
            "report": _read_json(output / "v1" / "experiment-report.json"),
            "claims": _read_json(output / "claims.json"),
            "source_inventory": source_inventory,
            "source_files": source_files,
            "heldout_commitments": _read_json(output / "observation" / "heldout-commitments.json"),
            "heldout_disclosure": _read_json(output / "observation" / "heldout-disclosure.json"),
            "trace_batch": _bounded_trace(output / "observation" / "trace.jsonl.gz"),
        }
        corpus = {
            "receipts": evidence["receipts"],
            "report": evidence["report"],
            "claims": evidence["claims"],
            "replayState": _read_json(output / "replay-state.json"),
            "sourceInventory": evidence["source_inventory"],
            "sourceFiles": evidence["source_files"],
            "heldoutCommitments": evidence["heldout_commitments"],
            "heldoutDisclosure": evidence["heldout_disclosure"],
            "traceBatch": evidence["trace_batch"],
        }
        result = {
            "events": _read_jsonl(output / "observation" / "events.jsonl"),
            "bundle": bundle,
            "cue_map": _read_json(output / "cue-map.json"),
            "replay": _read_json(output / "replay-state.json"),
            "evidence": evidence,
            "evidence_envelope": {
                "corpus": corpus,
                "verification": verification,
                "canonicalPayload": _read_json(output / "canonical-payload.json"),
                "canonicalPayloadText": (output / "canonical-payload.json").read_text(encoding="utf-8"),
                "cueMap": _read_json(output / "cue-map.json"),
                "cueMapText": (output / "cue-map.json").read_text(encoding="utf-8"),
                "claimsArtifact": _read_json(output / "claims.json"),
                "claimsArtifactText": (output / "claims.json").read_text(encoding="utf-8"),
                "replayStateText": (output / "replay-state.json").read_text(encoding="utf-8"),
                "eventsText": (output / "observation" / "events.jsonl").read_text(encoding="utf-8"),
                "receiptsText": (output / "v1" / "receipts.jsonl").read_text(encoding="utf-8"),
                "sourceInventoryArtifact": source_inventory,
                "sourceInventoryText": (output / "observation" / "source-inventory.json").read_text(encoding="utf-8"),
            },
            "archive_bytes": archive.read_bytes(),
        }
    return result


def _forge_source(event_schema: dict, bundle_schema: dict, cue_schema: dict, replay_schema: dict) -> str:
    domain_type_schema = copy.deepcopy(event_schema)
    domain_type_schema.pop("allOf", None)
    domain_type_schema["properties"]["payload"] = {
        "type": "object",
        "additionalProperties": True,
    }
    seed_schema = copy.deepcopy(event_schema["$defs"]["payloadTypes"]["seed"])
    focus_schema = copy.deepcopy(event_schema["$defs"]["payloadTypes"]["strategy"])
    feed_schema = {
        "type": "object",
        "properties": {"seed": seed_schema, "narrative_focus": focus_schema},
        "required": ["seed", "narrative_focus"],
        "additionalProperties": False,
    }
    schemas = {
        "domainEventJsonSchema": event_schema,
        "domainEventTypeJsonSchema": domain_type_schema,
        "runBundleJsonSchema": bundle_schema,
        "cueMapJsonSchema": cue_schema,
        "replayStateJsonSchema": replay_schema,
        "feedRequestJsonSchema": feed_schema,
    }
    declarations = "\n\n".join(
        f"const {name} = {_pretty(value)} as const;" for name, value in schemas.items()
    )
    float_paths = _pretty(_event_float_paths(event_schema))
    return f'''// Generated by scripts/export_web_schemas.py. Do not edit by hand.
import Ajv2020, {{ type ValidateFunction }} from "ajv/dist/2020.js";
import type {{ FromSchema }} from "json-schema-to-ts";
import {{ z }} from "zod";

{declarations}

export const DomainEventV1FloatPaths = {float_paths} as const;

const ajv = new Ajv2020({{ allErrors: true, strict: false, strictNumbers: true }});

function zodFromJsonSchema<T>(validator: ValidateFunction<T>, name: string): z.ZodType<T> {{
  return z.custom<T>((value) => validator(value), {{ message: `${{name}} did not match Phase A` }});
}}

type DomainEventWire = FromSchema<typeof domainEventTypeJsonSchema>;
type RunBundleWire = FromSchema<typeof runBundleJsonSchema>;
type CueMapWire = FromSchema<typeof cueMapJsonSchema>;
type ReplayStateWire = FromSchema<typeof replayStateJsonSchema>;
type FeedRequestWire = FromSchema<typeof feedRequestJsonSchema>;

export const DomainEventV1Schema = zodFromJsonSchema(
  ajv.compile<DomainEventWire>(domainEventJsonSchema),
  "DomainEventV1",
);
export const RunBundleV1Schema = zodFromJsonSchema(
  ajv.compile<RunBundleWire>(runBundleJsonSchema),
  "RunBundleV1",
);
export const CueMapV1Schema = zodFromJsonSchema(
  ajv.compile<CueMapWire>(cueMapJsonSchema),
  "CueMapV1",
);
export const ReplayStateV1Schema = zodFromJsonSchema(
  ajv.compile<ReplayStateWire>(replayStateJsonSchema),
  "ReplayStateV1",
);
export const FeedRequestV1Schema = zodFromJsonSchema(
  ajv.compile<FeedRequestWire>(feedRequestJsonSchema),
  "FeedRequestV1",
);

export const RunLifecycleSchema = z.enum([
  "RECEIVED",
  "CHAIN_VERIFIED_PROVISIONAL",
  "SEALED",
  "REJECTED",
]);

export type DomainEventV1 = z.infer<typeof DomainEventV1Schema>;
export type RunBundleV1 = z.infer<typeof RunBundleV1Schema>;
export type CueMapV1 = z.infer<typeof CueMapV1Schema>;
export type ReplayStateV1 = z.infer<typeof ReplayStateV1Schema>;
export type FeedRequestV1 = z.infer<typeof FeedRequestV1Schema>;
export type RunLifecycle = z.infer<typeof RunLifecycleSchema>;
'''


def _fixture_source(fixture: dict[str, object]) -> str:
    events = fixture["events"]
    return """// Generated from a sealed seed-33 Phase A run. Do not edit by hand.\n""" + "\n\n".join((
        f"export const pythonProducedEvents = {_pretty(events)} as const;",
        "export const pythonProducedDomainEvent = pythonProducedEvents[0];",
        f"export const pythonProducedBundle = {_pretty(fixture['bundle'])} as const;",
        f"export const pythonProducedCueMap = {_pretty(fixture['cue_map'])} as const;",
        f"export const pythonProducedReplayState = {_pretty(fixture['replay'])} as const;",
        f"export const pythonProducedEvidence = {_pretty(fixture['evidence'])} as const;",
        f"export const pythonProducedEvidenceEnvelope = {_pretty(fixture['evidence_envelope'])} as const;",
    )) + "\n"


def _write_or_check(path: Path, content: str, *, check: bool) -> bool:
    if check:
        return path.exists() and path.read_text(encoding="utf-8") == content
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")
    return True


def _write_or_check_bytes(path: Path, content: bytes, *, check: bool) -> bool:
    if check:
        return path.exists() and path.read_bytes() == content
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    return True


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    event_schema = _schema("forge-event-v1.schema.json")
    bundle_schema = _schema("run-bundle-v1.schema.json")
    cue_schema = _schema("cue-map-v1.schema.json")
    fixture = _python_fixture()
    replay = fixture["replay"]
    replay_schema = _replay_contract(replay, event_schema)
    archive_bytes = fixture.pop("archive_bytes")

    outputs = {
        FORGE_OUTPUT: _forge_source(event_schema, bundle_schema, cue_schema, replay_schema),
        FIXTURE_OUTPUT: _fixture_source(fixture),
        REPLAY_SCHEMA_OUTPUT: _pretty(replay_schema) + "\n",
    }
    stale = [path for path, content in outputs.items() if not _write_or_check(path, content, check=args.check)]
    if not _write_or_check_bytes(REFERENCE_ARCHIVE_OUTPUT, archive_bytes, check=args.check):
        stale.append(REFERENCE_ARCHIVE_OUTPUT)
    if stale:
        for path in stale:
            print(f"stale generated schema binding: {path.relative_to(ROOT)}", file=sys.stderr)
        return 1
    if not args.check:
        for path in [*outputs, REFERENCE_ARCHIVE_OUTPUT]:
            print(path.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
