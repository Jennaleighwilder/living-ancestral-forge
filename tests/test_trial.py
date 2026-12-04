from __future__ import annotations

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from ancestral_forge.contracts import ChildStatus
from ancestral_forge.evaluation import EvaluationCase
from ancestral_forge.hidden_gate import HiddenVerifier
from ancestral_forge.library import LearningLibrary
from ancestral_forge.operators import MutationFamily, ThresholdTask, breed_children
from ancestral_forge.receipts import ReceiptChainError, ReceiptLedger
from ancestral_forge.trial import RankingStrategy, rank_children, run_search


class ReceiptLedgerTests(unittest.TestCase):
    def test_chain_has_genesis_continuity_and_detects_payload_tamper(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "receipts.jsonl"
            ledger = ReceiptLedger(path)

            first = ledger.append({"child": "alpha", "status": "SCAR"})
            second = ledger.append({"child": "beta", "status": "GOLD"})

            verification = ledger.verify()
            self.assertTrue(verification.valid)
            self.assertEqual(verification.entries, 2)
            self.assertEqual(first["seq"], 0)
            self.assertEqual(first["prev_hash"], "0" * 64)
            self.assertEqual(second["prev_hash"], first["entry_hash"])
            self.assertEqual(verification.head_hash, second["entry_hash"])

            rows = [json.loads(line) for line in path.read_text().splitlines()]
            rows[0]["payload"]["status"] = "GOLD"
            path.write_text("\n".join(json.dumps(row) for row in rows) + "\n")

            tampered = ReceiptLedger(path).verify()
            self.assertFalse(tampered.valid)
            self.assertIn("entry_hash", tampered.error)


class TrialOrchestrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.root = Path(self.tempdir.name)
        self.workspace = self.root / "workspace"
        self.workspace.mkdir()
        (self.workspace / "sentinel.bin").write_bytes(b"parent-state\x00")
        self.public = (
            EvaluationCase("high", False, 90.0, 10.0, 90.0, True),
            EvaluationCase("low", True, 10.0, 10.0, 90.0, False),
        )
        self.hidden = (
            EvaluationCase("middle-true", True, 55.0, 10.0, 90.0, True),
            EvaluationCase("middle-false", False, 55.0, 10.0, 90.0, False),
            EvaluationCase("upper-equality", False, 90.0, 10.0, 90.0, True),
            EvaluationCase("lower-equality", True, 10.0, 10.0, 90.0, False),
        )
        self.task = ThresholdTask(
            "held-out-controller",
            "two_threshold_boolean_state_retention",
            10.0,
            90.0,
            self.public,
        )
        self.children = breed_children(
            self.task,
            ("held-out-threshold-parent", "held-out-memory-parent"),
        )

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def child(self, family: MutationFamily):
        return next(item for item in self.children if item.mutation_family == family.value)

    def test_ranking_is_deterministic_and_cannot_access_hidden_gate(self) -> None:
        verifier = HiddenVerifier(self.hidden)
        fixed_a = rank_children(self.children, RankingStrategy.FIXED, seed=33)
        fixed_b = rank_children(self.children, RankingStrategy.FIXED, seed=999)
        random_a = rank_children(self.children, RankingStrategy.RANDOM, seed=33)
        random_b = rank_children(self.children, RankingStrategy.RANDOM, seed=33)
        lineage = rank_children(
            self.children,
            RankingStrategy.LINEAGE,
            priors={MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value: 2},
            seed=33,
        )

        self.assertEqual([c.child_id for c in fixed_a], [c.child_id for c in fixed_b])
        self.assertEqual([c.child_id for c in random_a], [c.child_id for c in random_b])
        self.assertEqual(
            lineage[0].mutation_family,
            MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value,
        )
        self.assertEqual(verifier.total_accesses, 0)

    def test_search_records_public_scar_hidden_scar_gold_and_exact_rollback(self) -> None:
        verifier = HiddenVerifier(self.hidden)
        ledger = ReceiptLedger(self.root / "receipts.jsonl")
        with LearningLibrary(self.root / "learning.sqlite3") as library:
            result = run_search(
                task=self.task,
                children=self.children,
                strategy=RankingStrategy.FIXED,
                seed=33,
                priors={},
                hidden_verifier=verifier,
                library=library,
                receipt_ledger=ledger,
                workspace=self.workspace,
            )

            self.assertEqual(
                [trial.child.mutation_family for trial in result.trials],
                [
                    MutationFamily.HIGH_THRESHOLD_ONLY.value,
                    MutationFamily.LOW_THRESHOLD_ONLY.value,
                    MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value,
                ],
            )
            self.assertEqual(
                [trial.child.status for trial in result.trials],
                [ChildStatus.SCAR, ChildStatus.SCAR, ChildStatus.GOLD],
            )
            self.assertEqual(verifier.access_count(self.child(MutationFamily.HIGH_THRESHOLD_ONLY)), 1)
            self.assertEqual(verifier.access_count(self.child(MutationFamily.LOW_THRESHOLD_ONLY)), 0)
            self.assertEqual(
                verifier.access_count(self.child(MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION)),
                1,
            )
            self.assertEqual(len(library.outcomes()), 3)
            self.assertEqual(len(library.lineage_edges()), 1)

        self.assertEqual(result.winner.mutation_family, MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value)
        self.assertTrue(all(trial.before_hash == trial.after_hash for trial in result.trials))
        self.assertEqual((self.workspace / "sentinel.bin").read_bytes(), b"parent-state\x00")
        self.assertFalse((self.workspace / "candidate.py").exists())
        self.assertTrue(ledger.verify().valid)

    def test_tampered_input_chain_aborts_before_admission_or_hidden_access(self) -> None:
        receipt_path = self.root / "receipts.jsonl"
        ledger = ReceiptLedger(receipt_path)
        ledger.append({"status": "SCAR", "child": "prior"})
        row = json.loads(receipt_path.read_text())
        row["payload"]["status"] = "GOLD"
        receipt_path.write_text(json.dumps(row) + "\n")
        tampered_ledger = ReceiptLedger(receipt_path)
        verifier = HiddenVerifier(self.hidden)

        with LearningLibrary(self.root / "learning.sqlite3") as library:
            with self.assertRaises(ReceiptChainError):
                run_search(
                    task=self.task,
                    children=self.children,
                    strategy=RankingStrategy.LINEAGE,
                    seed=33,
                    priors={},
                    hidden_verifier=verifier,
                    library=library,
                    receipt_ledger=tampered_ledger,
                    workspace=self.workspace,
                )

            self.assertEqual(library.outcomes(), [])
            self.assertEqual(library.lineage_edges(), [])
            self.assertEqual(verifier.total_accesses, 0)

    def test_failed_admission_is_marked_aborted_and_retry_can_continue(self) -> None:
        ledger = ReceiptLedger(self.root / "receipts.jsonl")
        library_path = self.root / "learning.sqlite3"
        with LearningLibrary(library_path) as library:
            first = run_search(
                task=self.task,
                children=self.children,
                strategy=RankingStrategy.FIXED,
                seed=33,
                priors={},
                hidden_verifier=HiddenVerifier(self.hidden),
                library=library,
                receipt_ledger=ledger,
                workspace=self.workspace,
            )
            committed_before = sum(
                json.loads(line)["payload"].get("admission_state") == "COMMITTED"
                for line in ledger.path.read_text().splitlines()
            )

            with self.assertRaises(sqlite3.IntegrityError):
                run_search(
                    task=self.task,
                    children=self.children,
                    strategy=RankingStrategy.FIXED,
                    seed=33,
                    priors={},
                    hidden_verifier=HiddenVerifier(self.hidden),
                    library=library,
                    receipt_ledger=ledger,
                    workspace=self.workspace,
                )

            rows = [json.loads(line) for line in ledger.path.read_text().splitlines()]
            self.assertEqual(rows[-1]["payload"]["admission_state"], "ABORTED")
            self.assertEqual(
                sum(row["payload"].get("admission_state") == "COMMITTED" for row in rows),
                committed_before,
            )
            self.assertEqual(len(library.outcomes()), len(first.trials))

        with LearningLibrary(self.root / "retry-learning.sqlite3") as retry_library:
            retried = run_search(
                task=self.task,
                children=self.children,
                strategy=RankingStrategy.FIXED,
                seed=33,
                priors={},
                hidden_verifier=HiddenVerifier(self.hidden),
                library=retry_library,
                receipt_ledger=ledger,
                workspace=self.workspace,
            )

        self.assertEqual(retried.winner.status, ChildStatus.GOLD)
        self.assertTrue(ledger.verify().valid)


if __name__ == "__main__":
    unittest.main()
