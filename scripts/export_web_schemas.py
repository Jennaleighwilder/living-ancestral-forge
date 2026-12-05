#!/usr/bin/env python3
"""Generate browser validators and literal fixtures from Phase A authority."""
from __future__ import annotations

import argparse
import copy
import json
import sqlite3
import sys
import tempfile
from dataclasses import asdict
from pathlib import Path
from unittest.mock import patch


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


def _python_aborted_event() -> dict[str, object]:
    from ancestral_forge.events import HashChainEventRecorder, verify_event_chain
    from ancestral_forge.instrumented import run_instrumented_experiment
    from ancestral_forge.library import LearningLibrary
    from ancestral_forge.run_contracts import FeedRequestV1

    captured = []
    initialize = LearningLibrary.__init__
    emit = HashChainEventRecorder.emit

    def failing_storage(library, path):
        initialize(library, path)
        library._connection.execute(
            """CREATE TRIGGER inject_failure BEFORE INSERT ON outcomes
            BEGIN SELECT RAISE(FAIL, 'storage failed'); END"""
        )

    def capture_event(recorder, event_type, *args):
        event = emit(recorder, event_type, *args)
        captured.append(event)
        return event

    with tempfile.TemporaryDirectory(prefix="forge-aborted-fixture-") as temporary:
        root = Path(temporary)
        with patch.object(LearningLibrary, "__init__", failing_storage), patch.object(
            HashChainEventRecorder, "emit", capture_event
        ):
            try:
                run_instrumented_experiment(
                    root / "failed-run",
                    FeedRequestV1(33, "lineage"),
                    trace_enabled=False,
                )
            except sqlite3.IntegrityError as error:
                if "storage failed" not in str(error):
                    raise
            else:
                raise RuntimeError("fault-injected fixture run unexpectedly succeeded")
        if list(root.iterdir()):
            raise RuntimeError("fault-injected fixture run published failed workspace state")

    if not captured or captured[-1].event_type.value != "admission.aborted":
        raise RuntimeError("fault-injected fixture run did not emit admission.aborted")
    if captured[-1].payload.get("error_code") != "IntegrityError":
        raise RuntimeError("fault-injected fixture run did not preserve its storage error code")
    if not verify_event_chain(captured):
        raise RuntimeError("fault-injected fixture event chain is invalid")
    return asdict(captured[-1])


def _python_fixture() -> dict[str, object]:
    sys.path.insert(0, str(ROOT / "src"))
    from ancestral_forge.run_contracts import FeedRequestV1
    from ancestral_forge.web_runtime import build_web_run

    built = build_web_run(FeedRequestV1(33, "lineage"))
    response = built.response
    envelope = response["evidence"]
    corpus = envelope["corpus"]
    return {
        "events": response["events"],
        "bundle": response["bundle"],
        "cue_map": envelope["cueMap"],
        "replay": corpus["replayState"],
        "evidence": {
            "receipts": corpus["receipts"],
            "report": corpus["report"],
            "claims": corpus["claims"],
            "source_inventory": corpus["sourceInventory"],
            "source_files": corpus["sourceFiles"],
            "heldout_commitments": corpus["heldoutCommitments"],
            "heldout_disclosure": corpus["heldoutDisclosure"],
            "trace_batch": corpus["traceBatch"],
        },
        "evidence_envelope": envelope,
        "aborted_event": _python_aborted_event(),
        "archive_bytes": built.archive_bytes,
    }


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
        f"export const pythonProducedAbortedEvent = {_pretty(fixture['aborted_event'])} as const;",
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
