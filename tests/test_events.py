from __future__ import annotations

import hashlib
import inspect
import json
import copy
import unittest
from dataclasses import asdict
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from ancestral_forge.evaluation import EvaluationCase, evaluate_cases
from ancestral_forge.events import (
    ForgeEventType,
    HashChainEventRecorder,
    NullEventSink,
    verify_event_chain,
)
from ancestral_forge.run_contracts import FeedRequestV1, RunEnvelopeV1
from ancestral_forge.source_refs import SourceRefV1, source_ref_for


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src/ancestral_forge/evaluation.py"
GENESIS = "0" * 64

SOURCE_PATH_SPECIMENS = (
    ("src/ancestral_forge/subpackage/trial_v1.py", True), ("task.py", True),
    ("src/a\n/../trial.py", False), ("src/a\n//trial.py", False), ("src/a\n/trial.py", False),
    ("src/a\t/trial.py", False), ("src//trial.py", False), ("./trial.py", False),
    ("src/./trial.py", False), ("../trial.py", False), ("src/../trial.py", False),
    ("/src/trial.py", False), (r"C:\src\trial.py", False), ("C:trial.py", False),
    ("file:///src/trial.py", False), ("src/trial.py\n", False),
    ("src/é/trial.py", False), ("src/\x7f/trial.py", False),
)


def whitespace_specimens():
    whitespace = (0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0x85, 0xA0, 0x1680,
                  *range(0x2000, 0x200B), 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF)
    for point in whitespace:
        yield chr(point), False
    yield "\ufeff\u0085\u3000", False
    yield "\ufefftrial passed\u0085", True
    yield "\u0085🌱\ufeff", True


# Independent wire examples from the event contract. Include every permitted field.
EVENT_FIELDS = {
    "run.opened": "seed narrative_focus request_sha256 environment_id fixture_pack_id heldout_commitment_sha256",
    "task.declared": "task_id problem_family candidate_budget stop_rule public_case_set_sha256 heldout_commitment_sha256 fixture_pack_id",
    "parents.loaded": "task_id parent_ids",
    "child.bred": "task_id child_id parent_ids mutation_family source_sha256 lineage_sha256 void_blessing",
    "children.ranked": "task_id strategy seed child_ids verified_priors",
    "rollback.snapshot_captured": "trial_id child_id before_sha256",
    "public.case_started": "trial_id child_id case_id inputs",
    "public.case_passed": "trial_id child_id case_id expected actual error",
    "public.case_failed": "trial_id child_id case_id expected actual error",
    "public.suite.passed": "trial_id child_id passed_count total status reason",
    "public.suite.failed": "trial_id child_id passed_count total status reason",
    "hidden.access_consumed": "trial_id child_id fixture_pack_id heldout_commitment_sha256 access_count",
    "hidden.suite.passed": "trial_id child_id fixture_pack_id heldout_commitment_sha256 access_count passed_count total status reason",
    "hidden.suite.failed": "trial_id child_id fixture_pack_id heldout_commitment_sha256 access_count passed_count total status reason",
    "rollback.restored": "trial_id child_id before_sha256 after_sha256 restored",
    "admission.prepared": "trial_id child_id outcome_status prepared_receipt_hash",
    "admission.committed": "trial_id child_id outcome_status receipt_hash terminal_reason",
    "admission.aborted": "trial_id child_id prepared_receipt_hash aborted_receipt_hash error_code",
    "lineage.edge_created": "child_id parent_ids lineage_sha256 edge_hash",
    "prior.verified_updated": "mutation_family prior_before prior_after outcome_id",
    "manifest.sealed": "manifest_sha256 receipt_chain_head event_chain_head trace_sha256 replay_checksum",
}


def example_payload(kind, **updates):
    d = "a" * 64
    values = {
        "seed": 33, "narrative_focus": "lineage", "environment_id": "evolution-one",
        "fixture_pack_id": "training", "task_id": "task-1", "problem_family": "two_threshold",
        "candidate_budget": 5, "stop_rule": "Stop after the first GOLD.",
        "parent_ids": ["parent-b", "parent-a"], "child_id": "child-1",
        "mutation_family": "always_retain", "strategy": "random", "child_ids": ["child-1"],
        "verified_priors": {"always_retain": 2}, "trial_id": "trial-1", "case_id": "public-low",
        "inputs": {"state": True, "signal": 3.5, "low": 2.0, "high": 7.0},
        "expected": True, "actual": False, "error": None, "passed_count": 1,
        "total": 2, "status": "passed", "reason": "suite completed",
        "access_count": 1, "restored": True, "outcome_status": "SCAR",
        "terminal_reason": "public evaluation failed", "error_code": "SQLITE_BUSY",
        "prior_before": 1, "prior_after": 2, "outcome_id": "outcome-1",
    }
    return {**{field: values.get(field, d) for field in EVENT_FIELDS[kind].split()}, **updates}


def payload_specimens():
    """Exercise each field with the rest of its event intact."""
    for kind, partial, allowed in _field_specimens():
        yield kind, example_payload(kind, **partial), allowed
    for kind in ForgeEventType:
        full = example_payload(kind)
        for field in full:
            optional = kind == 'manifest.sealed' and field in ('event_chain_head', 'trace_sha256', 'replay_checksum')
            yield kind, {k:v for k,v in full.items() if k != field}, optional


def _field_specimens():
    for kind in EVENT_FIELDS:
        payload = example_payload(kind)
        yield ForgeEventType(kind), payload, True
        yield ForgeEventType(kind), dict(payload, undeclared=True), False
    task = ForgeEventType.TASK_DECLARED
    for key in ("sourceFile", "sourcePath", "path", "LANG", "ENV", "ENV\n", "environment",
                "salt", "HOST_ID", "hidden_fixture", "task_id\n", "TASK_ID", "cases"):
        yield task, {key: [{"signal": 7, "expected": True}] if key == "cases" else r"nested\trial.py"}, False
    for key in ("LANG", "ENV\n", "hidden_fixture", "salt", "path", "sourceFile", "expected"):
        yield ForgeEventType.PUBLIC_CASE_STARTED, {"inputs": {key: 1}}, False
        yield ForgeEventType.CHILDREN_RANKED, {"verified_priors": {key: 1}}, False
    for shape in ({"state": {"LANG": "en"}}, {"signal": [1, 2]}, {"low": "nested/trial.py"}):
        yield ForgeEventType.PUBLIC_CASE_STARTED, {"inputs": shape}, False
    yield ForgeEventType.CHILDREN_RANKED, {"verified_priors": {"always_retain": {"salt": "x"}}}, False
    yield ForgeEventType.PARENTS_LOADED, {"parent_ids": [{"host": "example"}]}, False
    yield ForgeEventType.HIDDEN_SUITE_FAILED, {"reason": {"expected": True}}, False
    yield ForgeEventType.HIDDEN_SUITE_PASSED, {"expected": True}, False
    yield ForgeEventType.TASK_DECLARED, {"task_id": "C:\\test"}, False
    for count, valid in ((1.0, True), (0, True), (True, False), (-1, False), (1.5, False)):
        yield ForgeEventType.HIDDEN_ACCESS_CONSUMED, {"access_count": count}, valid
    for kind, field in ((task, "stop_rule"), (ForgeEventType.PUBLIC_CASE_FAILED, "error"),
                        (ForgeEventType.HIDDEN_SUITE_FAILED, "reason"),
                        (ForgeEventType.ADMISSION_COMMITTED, "terminal_reason"),
                        (ForgeEventType.PUBLIC_CASE_PASSED, "actual")):
        for text, permitted in whitespace_specimens():
            yield kind, {field: text}, permitted


def digest(value):
    encoded = json.dumps(
        value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    )
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def seal(row):
    """Recompute hashes independently, including for deliberately invalid histories."""
    body = {
        key: value for key, value in row.items()
        if key not in ("event_id", "prev_hash", "event_hash")
    }
    row["event_id"] = "sha256:" + digest(body)
    row["event_hash"] = digest(dict(body, event_id=row["event_id"], prev_hash=row["prev_hash"]))
    return row


class EventTests(unittest.TestCase):
    def setUp(self):
        self.envelope = RunEnvelopeV1(FeedRequestV1(33, "lineage"))
        self.recorder = HashChainEventRecorder(self.envelope, source_root=ROOT)

    def emit(self, kind, cause=None, payload=None):
        return self.recorder.emit(kind, example_payload(kind) if payload is None else payload, ["receipt:b", "receipt:é"], cause, evaluate_cases)

    def history(self):
        first = self.emit(ForgeEventType.RUN_OPENED, payload=example_payload("run.opened", seed=33))
        self.emit(ForgeEventType.TASK_DECLARED, first.event_id)
        self.emit(ForgeEventType.PARENTS_LOADED, first.event_id)
        return self.recorder.events

    def test_recorder_takes_its_run_identity_from_a_run_envelope(self):
        with self.assertRaises((TypeError, ValueError)):
            HashChainEventRecorder(SimpleNamespace(run_id="invented"))

    def test_genesis_and_each_successor_bind_canonical_body_and_previous_hash(self):
        events = self.history()
        previous = GENESIS
        for seq, event in enumerate(events):
            wire = asdict(event)
            self.assertEqual(wire["schema"], "ancestral_program_forge_event/v1")
            self.assertEqual(wire["seq"], seq)
            self.assertEqual(wire["run_id"], self.envelope.run_id)
            self.assertEqual(wire["prev_hash"], previous)
            self.assertEqual(seal(dict(wire)), wire)
            previous = wire["event_hash"]
        self.assertIsNone(events[0].caused_by)
        self.assertEqual(events[2].caused_by, events[0].event_id)
        self.assertTrue(verify_event_chain(events))
        self.assertTrue(verify_event_chain(json.loads(json.dumps([asdict(e) for e in events]))))

    def test_semantic_manifest_seal_has_a_separate_closed_wire_contract(self):
        from ancestral_forge import replay

        opened = self.emit(ForgeEventType.RUN_OPENED)
        receipt_head = "a" * 64
        committed = self.recorder.emit(
            ForgeEventType.ADMISSION_COMMITTED,
            example_payload(ForgeEventType.ADMISSION_COMMITTED, receipt_hash=receipt_head),
            ["receipt:" + receipt_head], opened.event_id, evaluate_cases,
        )
        raw = self.recorder.emit(
            ForgeEventType.MANIFEST_SEALED,
            example_payload(ForgeEventType.MANIFEST_SEALED, receipt_chain_head=receipt_head),
            ["v1/manifest.json", "receipt:" + receipt_head], committed.event_id, evaluate_cases,
        )
        prefix = [asdict(opened), asdict(committed)]
        raw_wire = asdict(raw)
        projected = replay.semantic_seal(raw_wire)

        self.assertEqual(projected["schema"], "ancestral_program_forge_semantic_seal/v1")
        self.assertEqual(set(projected), {
            "schema", "run_id", "seq", "event_type", "caused_by", "source_ref",
            "evidence_refs", "payload", "event_id", "prev_hash", "event_hash",
        })
        self.assertEqual(projected["payload"], {"receipt_chain_head": raw.payload["receipt_chain_head"]})
        self.assertTrue(verify_event_chain(prefix))
        self.assertTrue(replay.verify_semantic_seal(prefix, projected))
        self.assertFalse(verify_event_chain([*prefix, projected]))

        projected["evidence_refs"].append("receipt:" + "b" * 64)
        projected["source_ref"]["end_line"] += 1
        self.assertEqual(asdict(raw), raw_wire)
        projected = replay.semantic_seal(raw_wire)

        contradictory = copy.deepcopy(projected)
        contradictory["payload"]["receipt_chain_head"] = "b" * 64
        contradictory["evidence_refs"] = ["v1/manifest.json", "receipt:" + "b" * 64]
        self.assertFalse(replay.verify_semantic_seal(prefix, seal(contradictory)))

        wrong_cause = copy.deepcopy(projected)
        wrong_cause["caused_by"] = opened.event_id
        self.assertFalse(replay.verify_semantic_seal(prefix, seal(wrong_cause)))

        wrong_refs = copy.deepcopy(projected)
        wrong_refs["evidence_refs"] = ["v1/manifest.json", "receipt:" + "b" * 64]
        self.assertFalse(replay.verify_semantic_seal(prefix, seal(wrong_refs)))

        second_raw = self.recorder.emit(
            ForgeEventType.MANIFEST_SEALED,
            example_payload(ForgeEventType.MANIFEST_SEALED, receipt_chain_head=receipt_head),
            ["v1/manifest.json", "receipt:" + receipt_head], raw.event_id, evaluate_cases,
        )
        self.assertFalse(replay.verify_semantic_seal(
            [*prefix, raw_wire], replay.semantic_seal(asdict(second_raw)),
        ))

        schema = json.loads((ROOT / "schemas/semantic-seal-v1.schema.json").read_bytes())
        self.assertEqual(schema["properties"]["schema"]["const"], projected["schema"])
        self.assertEqual(set(schema["required"]), set(projected))
        self.assertFalse(schema["additionalProperties"])
        self.assertEqual(
            schema["properties"]["payload"]["required"], ["receipt_chain_head"],
        )
        self.assertFalse(schema["properties"]["payload"]["additionalProperties"])

        changes = (
            {"run_id": "sha256:" + GENESIS},
            {"seq": 3},
            {"caused_by": "sha256:" + GENESIS},
            {"prev_hash": GENESIS},
            {"payload": {"receipt_chain_head": GENESIS}},
            {"source_ref": dict(projected["source_ref"], end_line=0)},
            {"evidence_refs": ["/not-portable"]},
            {"event_id": "sha256:" + GENESIS},
            {"event_hash": GENESIS},
        )
        for change in changes:
            with self.subTest(change=change):
                altered = copy.deepcopy(projected)
                altered.update(change)
                self.assertFalse(replay.verify_semantic_seal(prefix, altered))

    def test_independent_recorders_agree_across_key_order_but_bind_array_order(self):
        def loaded(payload, refs, envelope=self.envelope):
            recorder = HashChainEventRecorder(envelope)
            root = recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [], None, evaluate_cases)
            return recorder.emit(ForgeEventType.PARENTS_LOADED, payload, refs, root.event_id, evaluate_cases)
        a = loaded({"task_id": "one", "parent_ids": ["b", "a"]}, ["b", "é"])
        b = loaded({"parent_ids": ["b", "a"], "task_id": "one"}, ["b", "é"])
        self.assertEqual(a, b)
        self.assertNotEqual(a.event_id, loaded({"task_id": "one", "parent_ids": ["a", "b"]}, ["b", "é"]).event_id)
        self.assertNotEqual(a.event_id, loaded(a.payload, ["é", "b"]).event_id)
        other_run = RunEnvelopeV1(FeedRequestV1(34, "lineage"))
        self.assertNotEqual(a.event_id, loaded(a.payload, ["b", "é"], other_run).event_id)

    def test_function_and_decorated_class_source_spans_and_hash_come_from_repository_bytes(self):
        for symbol in (evaluate_cases, EvaluationCase):
            with self.subTest(symbol=symbol):
                recorder = HashChainEventRecorder(self.envelope)
                event = recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [], None, symbol)
                lines, start = inspect.getsourcelines(symbol)
                self.assertEqual(asdict(event.source_ref), {
                    "path": "src/ancestral_forge/evaluation.py",
                    "start_line": start,
                    "end_line": start + len(lines) - 1,
                    "file_sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
                })

    def test_source_must_be_an_inspected_symbol_inside_declared_root(self):
        recorder = HashChainEventRecorder(self.envelope, source_root=ROOT / "tests")
        for invalid in (evaluate_cases, "evaluation.py:1", {"start_line": 1}, len):
            with self.subTest(invalid=invalid), self.assertRaises((TypeError, ValueError)):
                recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [], None, invalid)
        self.assertEqual(tuple(recorder.events), ())

    def test_source_path_grammar_applies_to_references_and_rehashed_wire(self):
        row = asdict(self.emit(ForgeEventType.RUN_OPENED))
        for path, permitted in SOURCE_PATH_SPECIMENS:
            ref = dict(row["source_ref"], path=path)
            with self.subTest(path=path, check="reference"):
                if permitted:
                    self.assertEqual(SourceRefV1(**ref).path, path)
                else:
                    with self.assertRaises(ValueError):
                        SourceRefV1(**ref)
            with self.subTest(path=path, check="wire"):
                self.assertEqual(verify_event_chain([seal(dict(row, source_ref=ref))]), permitted)

    def test_evidence_ref_uses_explicit_nonblank_rule(self):
        row = asdict(self.emit(ForgeEventType.RUN_OPENED))
        for ref, permitted in whitespace_specimens():
            with self.subTest(ref=ref, check="wire"):
                self.assertEqual(verify_event_chain([seal(dict(row, evidence_refs=[ref]))]), permitted)
            with self.subTest(ref=ref, check="emission"):
                recorder = HashChainEventRecorder(self.envelope)
                if permitted:
                    event = recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [ref], None, evaluate_cases)
                    self.assertEqual(event.evidence_refs, [ref])
                else:
                    with self.assertRaises(ValueError):
                        recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [ref], None, evaluate_cases)

    def test_caller_mutation_cannot_change_recorded_event(self):
        first = self.emit(ForgeEventType.RUN_OPENED)
        payload = example_payload("public.case_started")
        expected = example_payload("public.case_started")
        evidence = ["trial:original"]
        event = self.recorder.emit(ForgeEventType.PUBLIC_CASE_STARTED, payload, evidence, first.event_id, evaluate_cases)
        payload["inputs"]["state"] = False
        evidence.append("trial:unknown")
        self.assertEqual(event.payload, expected)
        self.assertEqual(list(event.evidence_refs), ["trial:original"])
        event.payload["inputs"].clear()
        self.assertFalse(verify_event_chain([first, event]))
        self.assertTrue(verify_event_chain(self.recorder.events))

    def test_snapshot_precedes_source_resolution(self):
        first = self.emit(ForgeEventType.RUN_OPENED)
        payload = example_payload("public.case_started")
        expected = example_payload("public.case_started")
        refs = ["receipt:original"]
        def resolve(symbol, root):
            refs.append("")
            payload["inputs"]["state"] = False
            return source_ref_for(symbol, root)
        with patch("ancestral_forge.events.source_ref_for", side_effect=resolve):
            event = self.recorder.emit(ForgeEventType.PUBLIC_CASE_STARTED, payload, refs, first.event_id, evaluate_cases)
        self.assertEqual(event.payload, expected)
        self.assertEqual(event.evidence_refs, ["receipt:original"])
        self.assertTrue(verify_event_chain([first, event]))

    def test_payload_policy_checks_emission_and_rehashed_wire_rows(self):
        self.assertEqual(set(EVENT_FIELDS), {kind.value for kind in ForgeEventType})
        for kind, payload, permitted in payload_specimens():
            recorder = HashChainEventRecorder(self.envelope)
            empty = HashChainEventRecorder(self.envelope)
            prefix, cause = [], None
            if kind != ForgeEventType.RUN_OPENED:
                first = recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [], None, evaluate_cases)
                empty.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [], None, evaluate_cases)
                prefix, cause = [first], first.event_id
            clean = empty.emit(kind, example_payload(kind), [], cause, evaluate_cases)
            wire = seal(dict(asdict(clean), payload=payload))
            with self.subTest(path="wire", kind=kind, payload=payload):
                self.assertEqual(verify_event_chain([*prefix, wire]), permitted)
            with self.subTest(path="emission", kind=kind, payload=payload):
                if permitted:
                    event = recorder.emit(kind, payload, [], cause, evaluate_cases)
                    self.assertEqual(event.payload, payload)
                    if "access_count" in payload:
                        self.assertIs(type(event.payload["access_count"]), int)
                    self.assertTrue(verify_event_chain([*prefix, event]))
                else:
                    with self.assertRaises((TypeError, ValueError)):
                        recorder.emit(kind, payload, [], cause, evaluate_cases)

    def test_schema_projects_every_closed_runtime_payload_contract(self):
        from ancestral_forge.event_payload import EVENT_PAYLOAD_CONTRACTS, NON_WHITESPACE, PAYLOAD_TYPES, payload_schema_branches
        from ancestral_forge.source_refs import SOURCE_PATH_PATTERN
        schema = json.loads((ROOT / "schemas/forge-event-v1.schema.json").read_bytes())
        self.assertEqual(schema["allOf"], payload_schema_branches())
        self.assertEqual(schema["$defs"]["payloadTypes"], PAYLOAD_TYPES)
        self.assertEqual(schema["properties"]["source_ref"]["properties"]["path"]["pattern"], SOURCE_PATH_PATTERN)
        self.assertEqual(schema["properties"]["evidence_refs"]["items"]["pattern"], NON_WHITESPACE)
        self.assertEqual(set(EVENT_PAYLOAD_CONTRACTS), set(EVENT_FIELDS))
        for kind, fields in EVENT_FIELDS.items():
            self.assertEqual(set(EVENT_PAYLOAD_CONTRACTS[kind]), set(fields.split()))

    def test_each_required_field_is_checked_in_provisional_prefix_and_schema(self):
        schema = json.loads((ROOT / "schemas/forge-event-v1.schema.json").read_bytes())
        branches = {b["if"]["properties"]["event_type"]["const"]: b["then"]["properties"]["payload"]
                    for b in schema["allOf"]}
        examples = {kind: example_payload(kind) for kind in ForgeEventType}
        for kind, fields in EVENT_FIELDS.items():
            recorder = HashChainEventRecorder(self.envelope)
            prefix, cause = [], None
            if kind != "run.opened":
                root = recorder.emit("run.opened", examples["run.opened"], [], None, evaluate_cases)
                prefix, cause = [root], root.event_id
            event = asdict(recorder.emit(kind, examples[kind], [], cause, evaluate_cases))
            optional = {"trace_sha256", "event_chain_head", "replay_checksum"} if kind == "manifest.sealed" else set()
            required = set(fields.split()) - optional
            with self.subTest(kind=kind, schema=True):
                self.assertEqual(set(branches[kind].get("required", ())), required)
            for key in required:
                with self.subTest(kind=kind, field=key):
                    short = {k:v for k,v in event["payload"].items() if k != key}
                    self.assertFalse(verify_event_chain([*prefix, seal(dict(event, payload=short))]))

    def test_edited_reordered_duplicated_or_missing_middle_events_fail_verification(self):
        first, second, third = self.history()
        for events in ([], [second, first, third], [first, second, second], [first, third]):
            with self.subTest(length=len(events)):
                self.assertFalse(verify_event_chain(events))
        for key, val in (
            ("event_id", "sha256:" + GENESIS), ("prev_hash", GENESIS), ("event_hash", GENESIS),
            ("payload", {"changed": True}), ("evidence_refs", ["receipt:a", "receipt:b"]),
            ("source_ref", dict(asdict(second.source_ref), end_line=1)),
        ):
            changed = dict(asdict(second), **{key: val})
            with self.subTest(key=key):
                self.assertFalse(verify_event_chain([first, changed]))

    def test_only_run_opened_is_a_root_and_every_other_cause_precedes_event(self):
        with self.assertRaises(ValueError):
            self.emit(ForgeEventType.TASK_DECLARED)
        first = self.emit(ForgeEventType.RUN_OPENED)
        for kind, cause in (
            (ForgeEventType.RUN_OPENED, None),
            (ForgeEventType.RUN_OPENED, first.event_id),
            (ForgeEventType.TASK_DECLARED, None),
            (ForgeEventType.TASK_DECLARED, "sha256:" + GENESIS),
        ):
            with self.subTest(kind=kind, cause=cause), self.assertRaises(ValueError):
                self.emit(kind, cause)
        self.assertEqual(len(self.recorder.events), 1)

    def test_rehashed_wrong_run_or_cause_or_wire_shape_still_fails(self):
        first, second, third = (asdict(e) for e in self.history())
        other = RunEnvelopeV1(FeedRequestV1(34, "lineage"))
        for change in (
            {"run_id": other.run_id}, {"caused_by": third["event_id"]}, {"caused_by": None},
            {"event_type": "run.opened"}, {"event_type": "unknown"},
            {"seq": True}, {"schema": "unknown"}, {"extra": True},
            {"source_ref": dict(first["source_ref"], path="../forge.py")},
            {"source_ref": dict(first["source_ref"], extra=True)},
            {"source_ref": dict(first["source_ref"], end_line=0)},
            {"evidence_refs": "receipt"},
        ):
            with self.subTest(change=change):
                self.assertFalse(verify_event_chain([first, seal(dict(second, **change))]))
        for change in ({"event_type": "task.declared"}, {"caused_by": second["event_id"]}):
            with self.subTest(change=change):
                self.assertFalse(verify_event_chain([seal(dict(first, **change))]))

    def test_recording_rejects_noncanonical_or_volatile_data_before_append(self):
        for payload in (
            {"nested": [float("nan")]}, {"x": float("inf")}, {"x": float("-inf")},
            {1: "implicit key conversion"}, {"path": "/tmp/private"}, {"path": r"C:\data\file"},
            {"nested": [{"timestamp": 100}]}, {"host_id": "machine"}, {"worker_id": 4},
            {"hostname": "machine"}, {"x": object()}, ["array in place of object"],
        ):
            with self.subTest(payload=payload), self.assertRaises((ValueError, TypeError)):
                self.emit(ForgeEventType.RUN_OPENED, payload=payload)
        for refs in ("trial", [""], [1], ["/tmp/private"]):
            with self.subTest(refs=refs), self.assertRaises((ValueError, TypeError)):
                self.recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), refs, None, evaluate_cases)
        self.assertEqual(len(self.recorder.events), 0)

    def test_null_sink_permits_domain_calls_without_recording_an_event(self):
        self.assertIsNone(NullEventSink().emit(ForgeEventType.TASK_DECLARED, {}, [], None, evaluate_cases))

    def test_event_schema_closes_wire_objects_and_tracks_full_event_vocabulary(self):
        event = asdict(self.history()[0])
        schema = json.loads((ROOT / "schemas/forge-event-v1.schema.json").read_bytes())
        self.assertEqual(set(schema["required"]), set(event))
        self.assertFalse(schema["additionalProperties"])
        self.assertEqual(set(schema["properties"]["event_type"]["enum"]), {t.value for t in ForgeEventType})
        source = schema["properties"]["source_ref"]
        self.assertEqual(set(source["required"]), set(event["source_ref"]))
        self.assertFalse(source["additionalProperties"])
