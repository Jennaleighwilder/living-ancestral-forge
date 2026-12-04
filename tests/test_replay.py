import copy
import tempfile
import unittest
from dataclasses import asdict
from pathlib import Path

from ancestral_forge.contracts import canonical_sha256
from ancestral_forge.events import verify_event_chain
from ancestral_forge.instrumented import run_instrumented_experiment
from ancestral_forge.replay import replay_events
from ancestral_forge.run_contracts import FeedRequestV1


def rechain(rows):
    previous = "0" * 64
    ids = {}
    last = None
    for seq, row in enumerate(rows):
        old_id = row['event_id']
        # Maintain the existing causal graph through edits. A removed/reordered
        # parent uses the nearest preceding event for this chain-valid negative fixture.
        cause = ids.get(row['caused_by'], last)
        row.update(seq=seq, caused_by=cause)
        body = {k: v for k, v in row.items() if k not in ("event_id", "prev_hash", "event_hash")}
        cause = "sha256:" + canonical_sha256(body)
        previous_hash = previous
        previous = canonical_sha256(dict(body, event_id=cause, prev_hash=previous_hash))
        row.update(event_id=cause, prev_hash=previous_hash, event_hash=previous)
        ids[old_id] = last = cause
    return rows


class ReplayTests(unittest.TestCase):
    def test_rankings_use_their_own_candidate_batch_and_training_prior(self):
        ranks = [r for r in self.rows if r["event_type"] == "children.ranked"]
        prior = next(r for r in self.rows if r["event_type"] == "prior.verified_updated")
        for rank in ranks[:-1]:
            batch = [r for r in self.rows if r["event_type"] == "child.bred"
                     and r["payload"]["task_id"] == rank["payload"]["task_id"]]
            self.assertEqual(rank["caused_by"], batch[-1]["event_id"])
        self.assertEqual(ranks[-1]["caused_by"], prior["event_id"])
        self.assertEqual(ranks[-1]["payload"]["verified_priors"][prior["payload"]["mutation_family"]],
                         prior["payload"]["prior_after"])
        snapshots = {r["payload"]["trial_id"]:r["event_id"] for r in self.rows
                     if r["event_type"] == "rollback.snapshot_captured"}
        for start in (r for r in self.rows if r["event_type"] == "public.case_started"):
            self.assertEqual(start["caused_by"], snapshots[start["payload"]["trial_id"]])

    def test_consumer_mutation_cannot_change_ranking_priors_or_checksum(self):
        state = replay_events(self.rows)
        priors = state.rankings[-1].verified_priors
        try:
            priors["always_retain"] = 999
        except TypeError:
            pass
        body = asdict(state)
        self.assertEqual(canonical_sha256({k:v for k,v in body.items() if k != "checksum"}), state.checksum)
        self.assertIsInstance(body["rankings"][-1]["verified_priors"], dict)

    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as tmp:
            run = run_instrumented_experiment(Path(tmp) / "run", FeedRequestV1(33, "lineage"), False)
        cls.rows = [asdict(e) for e in run.events]

    def test_event_only_replay_reconstructs_admissions_and_checksum(self):
        state = asdict(replay_events(iter(self.rows)))
        checksum = state.pop("checksum")
        self.assertEqual(canonical_sha256(state), checksum)
        self.assertEqual(len(state["trials"]), 10)
        self.assertEqual([t["status"] for t in state["trials"]].count("GOLD"), 4)
        for t in state["trials"]:
            self.assertEqual(t["edge_hash"] is not None, t["status"] == "GOLD")
        with self.assertRaises(TypeError):
            replay_events(self.rows, {"cue_id": "root-joins"})

    def test_rehashed_semantic_corruptions(self):
        def cases():
            yield "truncated seal", lambda rows: rows.pop()
            def reorder(rows):
                pos = index(rows, "public.case_started")
                rows[pos], rows[pos+1] = rows[pos+1], rows[pos]
            yield "reordered public results", reorder
            yield "duplicate hidden access", lambda rows: rows.insert(index(rows, "hidden.access_consumed"), copy.deepcopy(rows[index(rows, "hidden.access_consumed")]))
            yield "omitted hidden access", lambda rows: rows.pop(index(rows, "hidden.access_consumed"))
            yield "missing GOLD edge", lambda rows: rows.pop(index(rows, "lineage.edge_created"))
            yield "SCAR ancestry", lambda rows: rows.insert(index(rows, "admission.committed")+1, copy.deepcopy(rows[index(rows, "lineage.edge_created")]))
            def abort(rows):
                row = rows[index(rows, "admission.committed")]
                from tests.test_events import example_payload
                row.update(event_type="admission.aborted", payload=example_payload("admission.aborted"))
            yield "aborted admission", abort
            for label, kind, change in (
                ("forged GOLD", "admission.committed", {"outcome_status":"GOLD"}),
                ("wrong attempt", "public.case_started", {"trial_id":"unknown"}),
                ("unrestored rollback", "rollback.restored", {"restored":False}),
                ("wrong public result", "public.case_passed", {"actual":False}),
                ("wrong prior", "prior.verified_updated", {"prior_after":3}),
                ("wrong lineage", "lineage.edge_created", {"parent_ids":["unknown"]}),
                ("wrong hidden pack", "hidden.access_consumed", {"fixture_pack_id":"unknown"}),
                ("missing public suite", "public.suite.passed", {"total":0}),
            ):
                yield label, lambda rows,k=kind,c=change: rows[index(rows,k)]["payload"].update(c)
            yield "orphan ref", lambda rows: rows[index(rows, "parents.loaded")]["evidence_refs"].append("child:orphan")
            def unrelated_prior(rows):
                rank = next(r for r in rows if r["event_type"] == "children.ranked" and r["payload"]["strategy"] == "lineage")
                rank["caused_by"] = rows[rank["seq"]-1]["event_id"]
            yield "lineage consumes random arm prior", unrelated_prior

        def index(rows, name):
            return next(i for i, r in enumerate(rows) if r["event_type"] == name)

        for label, corrupt in cases():
            with self.subTest(label=label):
                rows = copy.deepcopy(self.rows)
                corrupt(rows)
                rechain(rows)
                self.assertTrue(verify_event_chain(rows))
                with self.assertRaises(ValueError):
                    replay_events(rows)

    def test_committed_event_references_the_exact_prepared_entry(self):
        rows = copy.deepcopy(self.rows)
        event = next(r for r in rows if r["event_type"] == "admission.prepared")
        changed = "e" * 64
        event["payload"]["prepared_receipt_hash"] = changed
        event["evidence_refs"][-1] = "receipt:" + changed
        rechain(rows)
        self.assertTrue(verify_event_chain(rows))
        with self.assertRaisesRegex(ValueError, "COMMITTED receipt"):
            replay_events(rows)

    def test_public_failure_prepared_evidence_matches_the_observed_rollback(self):
        rows = copy.deepcopy(self.rows)
        failed = next(r for r in rows if r["event_type"] == "public.suite.failed")
        attempt = failed["payload"]["trial_id"]
        for event in rows:
            p = event["payload"]
            if p.get("trial_id") == attempt and event["event_type"].startswith("rollback."):
                p["before_sha256"] = "f" * 64
                if "after_sha256" in p:
                    p["after_sha256"] = p["before_sha256"]
        rechain(rows)
        self.assertTrue(verify_event_chain(rows))
        with self.assertRaisesRegex(ValueError, "PREPARED"):
            replay_events(rows)
