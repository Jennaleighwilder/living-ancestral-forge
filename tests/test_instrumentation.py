from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from dataclasses import FrozenInstanceError, asdict
from functools import wraps
from pathlib import Path
from unittest.mock import patch

from tests.test_events import example_payload
from ancestral_forge import evaluation, experiment
from ancestral_forge.hidden_gate import HiddenVerifier
from ancestral_forge.heldout import registered_study
from ancestral_forge.rollback import RollbackGuard
from ancestral_forge.source_refs import source_ref_for
from ancestral_forge.trial import RankingStrategy, rank_children, run_search
from ancestral_forge.events import HashChainEventRecorder, NullEventSink, verify_event_chain
from ancestral_forge.experiment import _fixtures, run_controlled_experiment, verify_experiment
from ancestral_forge.library import LearningLibrary
from ancestral_forge.operators import breed_children
from ancestral_forge.receipts import ReceiptLedger
from ancestral_forge.run_contracts import FeedRequestV1, RunEnvelopeV1, canonical_json_bytes


REFERENCE = Path(__file__).resolve().parents[1] / "artifacts/evolution-one-reference-20261202"
REQUEST = FeedRequestV1(33, "lineage")


def instrument(directory, request=REQUEST, trace_enabled=True):
    from ancestral_forge.instrumented import run_instrumented_experiment
    return run_instrumented_experiment(directory, request, trace_enabled=trace_enabled)


def database_rows(path):
    with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)) as connection:
        return {
            table: connection.execute(f"SELECT * FROM {table} ORDER BY child_id").fetchall()
            for table in ("outcomes", "lineage_edges")
        }


def assert_v1_parity(test, reference, candidate):
    for directory in (reference, candidate):
        test.assertEqual(verify_experiment(directory).errors, ())
    test.assertEqual({p.name for p in candidate.iterdir()}, {p.name for p in reference.iterdir()})
    for expected in reference.iterdir():
        if expected.suffix == ".sqlite3":
            test.assertEqual(database_rows(candidate / expected.name), database_rows(expected))
        elif expected.name != "manifest.json":
            test.assertEqual((candidate / expected.name).read_bytes(), expected.read_bytes())


def jsonl(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


class ObserverTests(unittest.TestCase):
    def test_sqlite_parity_uses_domain_identity_instead_of_insertion_order(self):
        source = REFERENCE / "fixed-library.sqlite3"
        target = self.root / "reordered.sqlite3"
        with closing(sqlite3.connect(source)) as existing, closing(sqlite3.connect(target)) as reordered:
            for table in ("outcomes", "lineage_edges"):
                create_sql = existing.execute(
                    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", (table,),
                ).fetchone()[0]
                reordered.execute(create_sql)
                rows = existing.execute(f"SELECT * FROM {table}").fetchall()
                placeholders = ",".join("?" for _ in rows[0])
                reordered.executemany(
                    f"INSERT INTO {table} VALUES ({placeholders})", reversed(rows),
                )
            reordered.commit()
        self.assertEqual(database_rows(source), database_rows(target))

    def test_private_fixture_modes_pin_reference_under_both_umasks(self):
        for mask in (0o022, 0o077):
            with self.subTest(mask=oct(mask)):
                old = os.umask(mask)
                try:
                    target = self.root / str(mask)
                    run = instrument(target, trace_enabled=False)
                finally:
                    os.umask(old)
                self.assertEqual(run.compat_report_path.read_bytes(), (REFERENCE / "experiment-report.json").read_bytes())
                self.assertEqual((run.v1_dir / "receipts.jsonl").read_bytes(), (REFERENCE / "receipts.jsonl").read_bytes())
                self.assertEqual(target.stat().st_mode & 0o777, 0o777 & ~mask)

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.output = self.root / "published"

    def test_full_v1_parity_with_no_observer_null_and_recorder(self):
        expected = json.loads((REFERENCE / "experiment-report.json").read_bytes())
        self.assertEqual(hashlib.sha256((REFERENCE / "manifest.json").read_bytes()).hexdigest(),
                         "17a379a725474f3bf25237ac335ce9f9c8bb02267e829dcef5a76e5256d9bc9e")
        recorder = HashChainEventRecorder(RunEnvelopeV1(REQUEST))
        for name, kwargs in (("off", {}), ("null", {"event_sink": NullEventSink()}),
                             ("recorder", {"event_sink": recorder})):
            with self.subTest(sink=name):
                target = self.root / name
                report = run_controlled_experiment(target, 33, **kwargs)
                self.assertEqual(report, expected)  # selection order, access counts and winners
                assert_v1_parity(self, REFERENCE, target)
        self.assertTrue(verify_event_chain(recorder.events))

    def test_exact_event_order_and_evidence_across_all_four_searches(self):
        result = instrument(self.output)
        events = result.events
        start = ["rollback.snapshot_captured", "public.case_started"]
        end = ["rollback.restored", "admission.prepared", "admission.committed"]
        public_fail = start + ["public.case_failed", "public.case_started", "public.case_failed", "public.suite.failed"] + end
        through_gate = start + ["public.case_passed", "public.case_started", "public.case_passed",
                                "public.suite.passed", "hidden.access_consumed"]
        hidden_fail = through_gate + ["hidden.suite.failed"] + end
        gold = through_gate + ["hidden.suite.passed"] + end + ["lineage.edge_created", "prior.verified_updated"]
        breeding = ["task.declared", "parents.loaded"] + ["child.bred"] * 5
        fixed = ["children.ranked"] + hidden_fail + public_fail + gold
        self.assertEqual([e.event_type for e in events],
                         ["run.opened"] + breeding * 2 + fixed * 2
                         + ["children.ranked"] + public_fail + hidden_fail + gold
                         + ["children.ranked"] + gold + ["manifest.sealed"])
        self.assertEqual([e.prev_hash for e in events], ["0" * 64] + [e.event_hash for e in events[:-1]])
        self.assertTrue(verify_event_chain(events))
        opened = events[0].payload
        self.assertEqual(opened["request_sha256"], result.run_id.removeprefix("sha256:"))
        self.assertEqual(opened["narrative_focus"], REQUEST.narrative_focus)
        receipts = jsonl(result.v1_dir / "receipts.jsonl")
        prepared = [r for r in receipts if r["payload"]["admission_state"] == "PREPARED"]
        committed = [r for r in receipts if r["payload"]["admission_state"] == "COMMITTED"]
        self.assertEqual([e.payload["prepared_receipt_hash"] for e in events if e.event_type == "admission.prepared"],
                         [r["entry_hash"] for r in prepared])
        self.assertEqual([e.payload["receipt_hash"] for e in events if e.event_type == "admission.committed"],
                         [r["entry_hash"] for r in committed])
        self.assertEqual([(e.payload["before_sha256"], e.payload["after_sha256"], e.payload["restored"])
                          for e in events if e.event_type == "rollback.restored"],
                         [(r["payload"]["rollback"]["before_sha256"], r["payload"]["rollback"]["after_sha256"], True)
                          for r in prepared])
        self.assertEqual([e.payload["child_id"] for e in events if e.event_type == "lineage.edge_created"],
                         [r["payload"]["child_id"] for r in committed if r["payload"]["status"] == "GOLD"])
        self.assertEqual([(e.payload["prior_before"], e.payload["prior_after"]) for e in events
                          if e.event_type == "prior.verified_updated"], [(1, 2)] * 4)
        self.assertEqual(events[-1].payload["manifest_sha256"],
                         hashlib.sha256((result.v1_dir / "manifest.json").read_bytes()).hexdigest())
        self.assertEqual(events[-1].payload["receipt_chain_head"], receipts[-1]["entry_hash"])

    def test_source_refs_identify_real_domain_boundaries(self):
        events = instrument(self.output).events
        symbols = {
            "run.opened": experiment._run_controlled_experiment,
            "task.declared": experiment._prepare_children,
            "parents.loaded": experiment._prepare_children,
            "child.bred": breed_children,
            "children.ranked": rank_children,
            "rollback.snapshot_captured": RollbackGuard.__enter__,
            "rollback.restored": RollbackGuard.__exit__,
            "lineage.edge_created": LearningLibrary.record_outcome,
            "prior.verified_updated": LearningLibrary.family_priors,
            "manifest.sealed": experiment._run_controlled_experiment,
        }
        for event in events:
            kind = event.event_type
            if kind.startswith("public."):
                symbol = evaluation.evaluate_cases
            elif kind.startswith("hidden."):
                symbol = HiddenVerifier.verify
            elif kind.startswith("admission."):
                symbol = run_search
            else:
                symbol = symbols[kind]
            self.assertEqual(event.source_ref, source_ref_for(symbol))

    def test_fire_and_forget_listener_cannot_modify_domain_and_receives_real_causes(self):
        seen = []
        class Listener:
            def emit(self, kind, payload, refs, caused_by, source_symbol):
                seen.append((kind, caused_by))
                for value in payload.values():
                    if isinstance(value, (dict, list)):
                        value.clear()
                payload.clear()
                return None
        report = run_controlled_experiment(self.output, event_sink=Listener())
        canonical = instrument(self.root / "reference").events
        self.assertEqual(seen, [(e.event_type, e.caused_by) for e in canonical])
        self.assertEqual(report, json.loads((REFERENCE / "experiment-report.json").read_bytes()))

    def test_recording_listener_can_discard_its_return_value(self):
        class Listener(HashChainEventRecorder):
            def emit(self, *args):
                super().emit(*args)
                return None
        listener = Listener(RunEnvelopeV1(REQUEST))
        report = run_controlled_experiment(self.output, event_sink=listener)
        self.assertEqual(report, json.loads((REFERENCE / "experiment-report.json").read_bytes()))
        self.assertTrue(verify_event_chain(listener.events))

    def test_legacy_verifier_override_still_accepts_unobserved_search(self):
        class LegacyVerifier(HiddenVerifier):
            def verify(self, child):
                return super().verify(child)
        with patch.object(experiment, "HiddenVerifier", LegacyVerifier):
            report = run_controlled_experiment(self.output)
        self.assertEqual(report, json.loads((REFERENCE / "experiment-report.json").read_bytes()))

    def test_direct_search_continues_the_stored_recorder_head(self):
        class ReturnlessRecorder(HashChainEventRecorder):
            def emit(self, *args):
                super().emit(*args)

        request = FeedRequestV1(33, "fixed")
        envelope = RunEnvelopeV1(request)
        task, hidden, _, _ = _fixtures()
        children = breed_children(task, ("threshold", "memory"))
        for recorder_type in (HashChainEventRecorder, ReturnlessRecorder):
            with self.subTest(recorder=recorder_type.__name__):
                recorder = recorder_type(envelope)
                recorder.emit("run.opened", example_payload("run.opened", seed=request.seed), (), None, run_controlled_experiment)
                if recorder_type is ReturnlessRecorder:
                    recorder.emit("task.declared", example_payload("task.declared", task_id=task.task_id), (),
                                  recorder.events[-1].event_id, run_search)
                previous = recorder.events[-1]
                work = self.root / recorder_type.__name__
                workspace = work / "workspace"
                workspace.mkdir(parents=True)
                with LearningLibrary(work / "learning.sqlite3") as library:
                    result = run_search(
                        task=task, children=children, strategy=RankingStrategy.FIXED, seed=request.seed,
                        priors={}, hidden_verifier=HiddenVerifier(hidden), library=library,
                        receipt_ledger=ReceiptLedger(work / "receipts.jsonl"), workspace=workspace,
                        event_sink=recorder,
                    )
                self.assertEqual(result.winner.status, "GOLD")
                events = recorder.events
                ranked = events[previous.seq + 1]
                self.assertEqual((ranked.event_type, ranked.caused_by), ("children.ranked", previous.event_id))
                self.assertEqual([e.prev_hash for e in events[1:]], [e.event_hash for e in events[:-1]])
                self.assertEqual({e.run_id for e in events}, {envelope.run_id})
                self.assertTrue(verify_event_chain(events))

    def test_legacy_verifier_override_with_observer_preserves_domain_and_reports_returned_facts(self):
        captured = []
        observed = []
        timeline = []
        original_library_init = LearningLibrary.__init__

        def initialize_with_alternate_page_layout(library, path):
            with closing(sqlite3.connect(path)) as connection:
                connection.execute("PRAGMA page_size=8192")
                connection.execute("VACUUM")
            original_library_init(library, path)

        class LegacyVerifier(HiddenVerifier):
            def verify(self, child):
                result = super().verify(child)
                captured.append(result)
                timeline.append("returned")
                return result

        class Listener:
            def emit(self, kind, payload, refs, caused_by, source_symbol):
                if kind.startswith("hidden."):
                    observed.append(payload)
                    timeline.append(kind.value)

        with (
            patch.object(experiment, "HiddenVerifier", LegacyVerifier),
            patch.object(LearningLibrary, "__init__", initialize_with_alternate_page_layout),
        ):
            report = run_controlled_experiment(self.output, event_sink=Listener())
        self.assertEqual(report, json.loads((REFERENCE / "experiment-report.json").read_bytes()))
        page_sizes = []
        for directory in (REFERENCE, self.output):
            with closing(sqlite3.connect(directory / "fixed-library.sqlite3")) as connection:
                page_sizes.append(connection.execute("PRAGMA page_size").fetchone()[0])
        self.assertEqual(page_sizes, [4096, 8192])
        self.assertEqual(len(captured), 7)
        for i, result in enumerate(captured):
            self.assertEqual(timeline[3*i:3*i+3], [
                "returned", "hidden.access_consumed", "hidden.suite.passed" if result.passed else "hidden.suite.failed",
            ])
            access, suite = observed[2*i:2*i+2]
            self.assertEqual((access["child_id"], access["access_count"]), (result.child_id, result.access_count))
            self.assertEqual((suite["passed_count"], suite["total"]), (result.evaluation.passed_count, result.evaluation.total))
            self.assertFalse({"cases", "inputs", "actual", "expected", "salt_hex"} & (access.keys() | suite.keys()))
        assert_v1_parity(self, REFERENCE, self.output)

    def test_exception_inside_legacy_verification_propagates_once(self):
        attempts = []
        class FailingVerifier(HiddenVerifier):
            def verify(self, child):
                attempts.append(child.child_id)
                raise TypeError("domain verification failed")

        recorder = HashChainEventRecorder(RunEnvelopeV1(REQUEST))
        with patch.object(experiment, "HiddenVerifier", FailingVerifier):
            with self.assertRaisesRegex(TypeError, "domain verification failed"):
                run_controlled_experiment(self.output, event_sink=recorder)
        self.assertEqual(len(attempts), 1)
        self.assertFalse(any(e.event_type.startswith("hidden.") for e in recorder.events))
        self.assertFalse(self.output.exists())

    def test_observer_aware_overrides_keep_completed_facts_when_the_override_raises(self):
        class AfterVerification(HiddenVerifier):
            def finish(self, child, options):
                calls.append(options)
                super().verify(child, **options)
                raise original_error

        class NamedKeywords(AfterVerification):
            def verify(self, child, *, event_sink=None, fixture_pack_id=None, heldout_commitment_sha256=None):
                return self.finish(child, {
                    "event_sink": event_sink, "fixture_pack_id": fixture_pack_id,
                    "heldout_commitment_sha256": heldout_commitment_sha256,
                })

        class VariableKeywords(AfterVerification):
            def verify(self, child, **kwargs):
                return self.finish(child, kwargs)

        class LegacySignature(AfterVerification):
            def verify(self, child):
                return self.finish(child, {})

        class DecoratedKeywords(LegacySignature):
            @wraps(LegacySignature.verify)
            def verify(self, child, **kwargs):
                return self.finish(child, kwargs)

        for verifier in (NamedKeywords, VariableKeywords, DecoratedKeywords):
            with self.subTest(verifier=verifier.__name__):
                calls = []
                original_error = TypeError("override failed after base verification")
                recorder = HashChainEventRecorder(RunEnvelopeV1(REQUEST))
                with patch.object(experiment, "HiddenVerifier", verifier), self.assertRaises(TypeError) as outcome:
                    run_controlled_experiment(self.output, event_sink=recorder)

                self.assertIs(outcome.exception, original_error)
                self.assertEqual(len(calls), 1)
                hidden = [e for e in recorder.events if e.event_type.startswith("hidden.")]
                self.assertEqual([e.event_type for e in hidden], ["hidden.access_consumed", "hidden.suite.failed"])
                self.assertEqual(hidden[0].payload["access_count"], 1)
                self.assertEqual((hidden[1].payload["passed_count"], hidden[1].payload["total"]), (3, 4))
                self.assertEqual(set(calls[0]), {"event_sink", "fixture_pack_id", "heldout_commitment_sha256"})
                self.assertIsNotNone(calls[0]["event_sink"])
                self.assertEqual(calls[0]["fixture_pack_id"], "training-controller-20-80")
                self.assertEqual(calls[0]["heldout_commitment_sha256"],
                                 "b16cf13bd8ddc9dab7b0f9811e57af491c59acfffa0ff31a5801ed5bb24996d3")
                for event in hidden:
                    self.assertEqual(event.source_ref, source_ref_for(HiddenVerifier.verify))
                    self.assertEqual(event.payload["fixture_pack_id"], calls[0]["fixture_pack_id"])
                    self.assertEqual(event.payload["heldout_commitment_sha256"], calls[0]["heldout_commitment_sha256"])
                self.assertTrue(verify_event_chain(recorder.events))
                self.assertEqual(recorder.events[-1].event_type, "rollback.restored")
                self.assertEqual(list(self.root.iterdir()), [])

    def test_every_file_evidence_reference_resolves_in_its_published_layout(self):
        recorder = HashChainEventRecorder(RunEnvelopeV1(REQUEST))
        direct = self.root / "direct"
        run_controlled_experiment(direct, event_sink=recorder)
        bundled = instrument(self.output)
        for root, events, manifest in ((direct, recorder.events, "manifest.json"),
                                       (self.output, bundled.events, "v1/manifest.json")):
            with self.subTest(root=root):
                files = [ref for event in events for ref in event.evidence_refs if ":" not in ref]
                self.assertIn(manifest, events[-1].evidence_refs)
                for ref in files:
                    path = (root / ref).resolve()
                    self.assertTrue(path.is_relative_to(root.resolve()) and path.is_file(), ref)
                self.assertEqual(hashlib.sha256((root / manifest).read_bytes()).hexdigest(),
                                 events[-1].payload["manifest_sha256"])

    def test_direct_observer_failure_preserves_empty_output(self):
        class StopAtSeal:
            def emit(self, kind, payload, refs, caused_by, source_symbol):
                if kind == "manifest.sealed":
                    raise OSError("observer unavailable")
        self.output.mkdir()
        with self.assertRaisesRegex(OSError, "observer unavailable"):
            run_controlled_experiment(self.output, event_sink=StopAtSeal())
        self.assertEqual(list(self.output.iterdir()), [])

    def test_public_event_brackets_each_actual_case_call(self):
        timeline = []
        recorder = HashChainEventRecorder(RunEnvelopeV1(REQUEST))
        real_emit = recorder.emit
        real_approved = evaluation.approved_step

        def watch(kind, *args):
            timeline.append(str(kind.value))
            return real_emit(kind, *args)

        def step_for(child):
            step = real_approved(child)
            def timed_step(*inputs):
                timeline.append("execute")
                return step(*inputs)
            return timed_step

        with patch.object(recorder, "emit", side_effect=watch), patch.object(evaluation, "approved_step", step_for):
            run_controlled_experiment(self.output, event_sink=recorder)
        starts = [i for i, x in enumerate(timeline) if x == "public.case_started"]
        self.assertEqual(len(starts), 20)
        for i in starts:
            self.assertEqual(timeline[i+1], "execute")
            self.assertIn(timeline[i+2], ("public.case_passed", "public.case_failed"))
        for i, kind in enumerate(timeline):
            if kind == "hidden.access_consumed":
                self.assertEqual(timeline[i+1:i+5], ["execute"] * 4)
                self.assertIn(timeline[i+5], ("hidden.suite.passed", "hidden.suite.failed"))

    def test_bred_children_are_unchanged_even_when_sink_mutates_payload(self):
        class MutatingSink:
            def emit(self, kind, payload, refs, caused_by, source_symbol):
                payload["parent_ids"].clear()
                return None
        task = _fixtures()[0]
        args = task, ("threshold", "memory")
        expected = breed_children(*args)
        actual = breed_children(*args, event_sink=MutatingSink())
        self.assertEqual([canonical_json_bytes(asdict(c)) for c in actual],
                         [canonical_json_bytes(asdict(c)) for c in expected])

    def test_published_layout_chain_canonical_bytes_and_post_seal_disclosure(self):
        record_emit = HashChainEventRecorder.emit
        sealed = False
        def watch(recorder, kind, *args):
            nonlocal sealed
            self.assertFalse(self.output.exists())
            self.assertEqual(list(self.root.rglob("heldout-disclosure.json")), [])
            event = record_emit(recorder, kind, *args)
            if kind == "manifest.sealed":
                sealed = True
            return event
        with patch.object(HashChainEventRecorder, "emit", watch):
            result = instrument(self.output, trace_enabled=False)
        self.assertTrue(sealed)
        self.assertFalse(result.trace_enabled)
        with self.assertRaises(FrozenInstanceError):
            result.trace_enabled = True
        self.assertEqual(result.run_id, RunEnvelopeV1(REQUEST).run_id)
        self.assertEqual(result.output_dir, self.output)
        self.assertEqual(result.v1_dir, self.output / "v1")
        self.assertEqual(result.report, json.loads((result.v1_dir / "experiment-report.json").read_bytes()))
        self.assertEqual(result.compat_report_path, self.output / "compat/experiment-report.v1.json")
        self.assertEqual(result.compat_report_path.read_bytes(), (REFERENCE / "experiment-report.json").read_bytes())
        observation = self.output / "observation"
        self.assertEqual(result.events_path, observation / "events.jsonl")
        self.assertEqual(result.commitments_path, observation / "heldout-commitments.json")
        self.assertEqual(result.disclosure_path, observation / "heldout-disclosure.json")
        self.assertEqual({p.name for p in self.output.iterdir()}, {"v1", "compat", "observation"})
        self.assertEqual(set(observation.iterdir()), {result.events_path, result.commitments_path, result.disclosure_path})
        self.assertEqual(result.events_path.read_bytes(),
                         b"".join(canonical_json_bytes(asdict(e)) + b"\n" for e in result.events))
        self.assertEqual(result.event_chain_head, result.events[-1].event_hash)
        self.assertEqual(json.loads(result.commitments_path.read_bytes()), result.commitments)
        self.assertEqual(json.loads(result.disclosure_path.read_bytes()), result.disclosure)
        self.assertEqual(set(result.commitments), {"training-controller-20-80", "held-out-controller-10-90"})
        public_wire = result.events_path.read_bytes() + result.commitments_path.read_bytes()
        train, train_cases, held, held_cases = _fixtures()
        salt = registered_study()["fixture_sets"]["seed_33_commitment_salt_hex"]
        for task, cases in ((train, train_cases), (held, held_cases)):
            disclosed = result.disclosure[task.task_id]
            fixtures = [asdict(c) for c in cases]
            digest = hashlib.sha256(b"forge-heldout-v1\0" + bytes.fromhex(salt) + b"\0" + canonical_json_bytes(fixtures)).hexdigest()
            self.assertEqual(disclosed, {"commitment_sha256": digest, "fixtures": fixtures, "salt_hex": salt})
            self.assertEqual(result.commitments[task.task_id], {"commitment_sha256": digest})
            for case in cases:
                self.assertNotIn(case.case_id.encode(), public_wire)
        self.assertNotIn(salt.encode(), public_wire)
        for e in result.events:
            if e.event_type.startswith("hidden."):
                fields = {"trial_id", "child_id", "fixture_pack_id", "heldout_commitment_sha256", "access_count"}
                if e.event_type != "hidden.access_consumed":
                    fields.update(("passed_count", "total", "status", "reason"))
                self.assertEqual(set(e.payload), fields)
                self.assertEqual(e.payload["access_count"], 1)
                self.assertEqual(e.payload["heldout_commitment_sha256"],
                                 result.commitments[e.payload["fixture_pack_id"]]["commitment_sha256"])

    def test_local_study_salts_and_events_are_reproducible(self):
        request = FeedRequestV1(7, "random")
        first = instrument(self.output, request)
        second = instrument(self.root / "other", request, trace_enabled=False)
        self.assertTrue(first.trace_enabled)
        self.assertEqual(first.events_path.read_bytes(), second.events_path.read_bytes())
        self.assertEqual(first.disclosure, second.disclosure)
        other_seed = instrument(self.root / "another-seed", FeedRequestV1(8, "random"))
        self.assertNotEqual(first.commitments, other_seed.commitments)
        self.assertEqual(first.events[0].payload["narrative_focus"], "random")

    def test_sink_failure_prevents_publication_even_at_final_append(self):
        emit = HashChainEventRecorder.emit
        for failure in ("public.case_started", "admission.committed", "manifest.sealed"):
            def fail_on(recorder, kind, *args):
                if kind == failure:
                    raise OSError("observer unavailable")
                return emit(recorder, kind, *args)
            with self.subTest(failure=failure), patch.object(HashChainEventRecorder, "emit", fail_on):
                with self.assertRaisesRegex(OSError, "observer unavailable"):
                    instrument(self.output)
                self.assertEqual(list(self.root.iterdir()), [])

    def test_storage_failure_appends_real_aborted_receipt_and_event_before_failure(self):
        receipts = []
        events = []
        append = ReceiptLedger.append
        emit = HashChainEventRecorder.emit
        def watch_append(ledger, payload):
            row = append(ledger, payload)
            self.assertEqual(jsonl(ledger.path)[-1], row)
            receipts.append(row)
            return row
        def watch_emit(recorder, kind, *args):
            e = emit(recorder, kind, *args)
            events.append(e)
            return e
        initialize = LearningLibrary.__init__
        def failing_storage(library, path):
            initialize(library, path)
            library._connection.execute("""CREATE TRIGGER inject_failure BEFORE INSERT ON outcomes
                BEGIN SELECT RAISE(FAIL, 'storage failed'); END""")
        with patch.object(ReceiptLedger, "append", watch_append), patch.object(HashChainEventRecorder, "emit", watch_emit), \
                patch.object(LearningLibrary, "__init__", failing_storage):
            with self.assertRaisesRegex(sqlite3.IntegrityError, "storage failed"):
                instrument(self.output)
        self.assertEqual([r["payload"]["admission_state"] for r in receipts], ["PREPARED", "ABORTED"])
        self.assertEqual([e.event_type for e in events[-3:]], ["rollback.restored", "admission.prepared", "admission.aborted"])
        aborted = events[-1].payload
        self.assertEqual(aborted["prepared_receipt_hash"], receipts[0]["entry_hash"])
        self.assertEqual(aborted["aborted_receipt_hash"], receipts[1]["entry_hash"])
        self.assertEqual(aborted["error_code"], "IntegrityError")
        self.assertTrue(verify_event_chain(events))
        self.assertEqual(events[-1].source_ref, source_ref_for(run_search))
        self.assertEqual(list(self.root.iterdir()), [])

    def test_existing_empty_target_can_publish_and_nonempty_target_is_preserved(self):
        self.output.mkdir()
        result = instrument(self.output)
        with self.assertRaises(FileExistsError):
            instrument(self.output)
        self.assertEqual(jsonl(result.events_path)[-1]["event_hash"], result.event_chain_head)
        self.assertEqual(list(self.root.iterdir()), [self.output])
