"""Closed V1 event payload contracts for the recorder and Draft 2020-12 consumers."""
from __future__ import annotations

import math
import re

from .operators import MutationFamily


def _object(properties: dict) -> dict:
    return {"type": "object", "properties": properties, "additionalProperties": False}


# Shared wire shapes. Negative lookahead for any further character pins the actual
# end of a string in both Python and ECMAScript, including strings ending in LF.
_END = r"(?![^\n]|\n)"
# Unicode White_Space plus U+FEFF, shared with the evidence and cue-map schemas.
NON_WHITESPACE = (
    r"[^\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A"
    r"\u2028\u2029\u202F\u205F\u3000\uFEFF]"
)
_NO_TIME = r"(?![0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ][0-9]{2}:)"
_ID_PATTERN = "^" + _NO_TIME + r"(?![A-Za-z]:)[A-Za-z0-9][A-Za-z0-9._:-]*" + _END
_TEXT_PATTERN = (
    "^" + _NO_TIME + r"(?![A-Za-z]:)(?=[^\x00-\x1f]*" + NON_WHITESPACE
    + r")[^/\\\x00-\x1f]+" + _END
)
_ID = {"type": "string", "pattern": _ID_PATTERN}
_NUMBER = {"type": "number"}
_COUNT = {"type": "integer", "minimum": 0}
_BOOL = {"type": "boolean"}
_FAMILIES = [family.value for family in MutationFamily]

PAYLOAD_TYPES = {
    "identifier": _ID,
    "identifiers": {"type": "array", "items": _ID},
    "digest": {"type": "string", "pattern": "^[0-9a-f]{64}" + _END},
    "count": _COUNT,
    "seed": {**_COUNT, "maximum": 4294967295},
    "boolean": _BOOL,
    "text": {"type": "string", "pattern": _TEXT_PATTERN},
    "optionalText": {"type": ["string", "null"], "pattern": _TEXT_PATTERN},
    "actual": {"type": ["boolean", "null", "number", "string"], "pattern": _TEXT_PATTERN},
    "strategy": {"type": "string", "enum": ["fixed", "random", "lineage"]},
    "mutationFamily": {"type": "string", "enum": _FAMILIES},
    "inputs": {**_object({"state": _BOOL, "signal": _NUMBER, "low": _NUMBER, "high": _NUMBER}),
               "required": ["state", "signal", "low", "high"]},
    "priors": _object(dict.fromkeys(_FAMILIES, _COUNT)),
}
_FIELD_TYPES = {
    **dict.fromkeys("environment_id fixture_pack_id task_id problem_family child_id trial_id case_id "
                    "outcome_id error_code status outcome_status".split(), "identifier"),
    **dict.fromkeys("request_sha256 heldout_commitment_sha256 public_case_set_sha256 source_sha256 "
                    "lineage_sha256 void_blessing before_sha256 after_sha256 prepared_receipt_hash "
                    "receipt_hash aborted_receipt_hash edge_hash manifest_sha256 receipt_chain_head "
                    "event_chain_head trace_sha256 replay_checksum".split(), "digest"),
    **dict.fromkeys("candidate_budget passed_count total access_count prior_before prior_after".split(), "count"),
    **dict.fromkeys(("parent_ids", "child_ids"), "identifiers"),
    **dict.fromkeys(("expected", "restored"), "boolean"),
    **dict.fromkeys(("strategy", "narrative_focus"), "strategy"),
    **dict.fromkeys(("error", "reason", "terminal_reason"), "optionalText"),
    "seed": "seed",
    "stop_rule": "text",
    "actual": "actual",
    "inputs": "inputs",
    "mutation_family": "mutationFamily",
    "verified_priors": "priors",
}


def _fields(names: str) -> dict[str, str]:
    return {name: _FIELD_TYPES[name] for name in names.split()}


_PUBLIC_CASE = _fields("trial_id child_id case_id expected actual error")
_PUBLIC_SUITE = _fields("trial_id child_id passed_count total status reason")
_HIDDEN_ACCESS = "trial_id child_id fixture_pack_id heldout_commitment_sha256 access_count"
_HIDDEN_SUITE = _fields(_HIDDEN_ACCESS + " passed_count total status reason")
EVENT_PAYLOAD_CONTRACTS = {
    "run.opened": _fields("seed narrative_focus request_sha256 environment_id fixture_pack_id heldout_commitment_sha256"),
    "task.declared": _fields("task_id problem_family candidate_budget stop_rule public_case_set_sha256 heldout_commitment_sha256 fixture_pack_id"),
    "parents.loaded": _fields("task_id parent_ids"),
    "child.bred": _fields("task_id child_id parent_ids mutation_family source_sha256 lineage_sha256 void_blessing"),
    "children.ranked": _fields("task_id strategy seed child_ids verified_priors"),
    "rollback.snapshot_captured": _fields("trial_id child_id before_sha256"),
    "public.case_started": _fields("trial_id child_id case_id inputs"),
    "public.case_passed": _PUBLIC_CASE,
    "public.case_failed": _PUBLIC_CASE,
    "public.suite.passed": _PUBLIC_SUITE,
    "public.suite.failed": _PUBLIC_SUITE,
    "hidden.access_consumed": _fields(_HIDDEN_ACCESS),
    "hidden.suite.passed": _HIDDEN_SUITE,
    "hidden.suite.failed": _HIDDEN_SUITE,
    "rollback.restored": _fields("trial_id child_id before_sha256 after_sha256 restored"),
    "admission.prepared": _fields("trial_id child_id outcome_status prepared_receipt_hash"),
    "admission.committed": _fields("trial_id child_id outcome_status receipt_hash terminal_reason"),
    "admission.aborted": _fields("trial_id child_id prepared_receipt_hash aborted_receipt_hash error_code"),
    "lineage.edge_created": _fields("child_id parent_ids lineage_sha256 edge_hash"),
    "prior.verified_updated": _fields("mutation_family prior_before prior_after outcome_id"),
    "manifest.sealed": _fields("manifest_sha256 receipt_chain_head event_chain_head trace_sha256 replay_checksum"),
}


def required_fields(kind: str) -> list[str]:
    # Phase A seals the physical V1 manifest before trace export and replay.
    optional = ("event_chain_head", "trace_sha256", "replay_checksum") if kind == "manifest.sealed" else ()
    return [name for name in EVENT_PAYLOAD_CONTRACTS[kind] if name not in optional]


def payload_schema_branches() -> list[dict]:
    branches = []
    for kind, fields in EVENT_PAYLOAD_CONTRACTS.items():
        properties = {field: {"$ref": "#/$defs/payloadTypes/" + rule} for field, rule in fields.items()}
        branches.append({
            "if": {"properties": {"event_type": {"const": kind}}},
            "then": {"properties": {"payload": {**_object(properties), "required": required_fields(kind)}}},
        })
    return branches


def _normalize(value, schema: dict):
    """Apply the V1 shapes above, preserving JSON number values and normalizing integer fields."""
    types = schema["type"]
    if isinstance(types, str):
        types = (types,)
    if value is None and "null" in types:
        return None
    if type(value) is bool and "boolean" in types:
        return value
    if type(value) in (float, int):
        if type(value) is float and not math.isfinite(value):
            raise ValueError("expected a finite JSON number")
        if "number" in types:
            return value
        if "integer" in types and (type(value) is int or value.is_integer()):
            integer = int(value)
            if integer >= schema["minimum"] and ("maximum" not in schema or integer <= schema["maximum"]):
                return integer
    elif isinstance(value, str) and "string" in types:
        if "enum" in schema and value not in schema["enum"]:
            raise ValueError("unknown enumerated value")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            raise ValueError("invalid event string")
        return value
    elif isinstance(value, (list, tuple)) and "array" in types:
        return [_normalize(item, schema["items"]) for item in value]
    elif isinstance(value, dict) and "object" in types:
        fields = schema["properties"]
        if value.keys() <= fields.keys() and all(key in value for key in schema.get("required", ())):
            return {key: _normalize(item, fields[key]) for key, item in value.items()}
    raise ValueError("value outside the declared event field contract")


def normalize_payload(kind: str, payload: dict) -> dict:
    fields = EVENT_PAYLOAD_CONTRACTS[kind]
    if not isinstance(payload, dict) or not payload.keys() <= fields.keys():
        raise ValueError(f"undeclared payload field for {kind}")
    if any(key not in payload for key in required_fields(kind)):
        raise ValueError(f"missing required payload field for {kind}")
    return {key: _normalize(item, PAYLOAD_TYPES[fields[key]]) for key, item in payload.items()}


_ABSOLUTE_PATH = re.compile(r"^(?:[/\\]|[A-Za-z]:[/\\]|file:/{1,3})")
_WALL_CLOCK = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ][0-9]{2}:[0-9]{2}:")


def is_nonblank_text(value: object) -> bool:
    """Whether a string contains a character outside the V1 wire whitespace set."""
    return isinstance(value, str) and re.search(NON_WHITESPACE, value) is not None


def check_evidence_refs(refs: list | tuple) -> None:
    if not isinstance(refs, (tuple, list)):
        raise ValueError("evidence_refs must be an array")
    for ref in refs:
        if not is_nonblank_text(ref) or _ABSOLUTE_PATH.match(ref) or _WALL_CLOCK.match(ref):
            raise ValueError("evidence_refs must contain portable nonempty strings")
