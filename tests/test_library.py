from __future__ import annotations

import sqlite3
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from ancestral_forge.contracts import ChildStatus
from ancestral_forge.evaluation import EvaluationCase, evaluate_cases
from ancestral_forge.hidden_gate import HiddenVerifier
from ancestral_forge.library import AdmissionError, LearningLibrary
from ancestral_forge.operators import MutationFamily, ThresholdTask, breed_children


class LearningLibraryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tempdir.name) / "learning.sqlite3"
        self.public = (
            EvaluationCase("high", False, 80.0, 20.0, 80.0, True),
            EvaluationCase("low", True, 20.0, 20.0, 80.0, False),
        )
        hidden = (
            EvaluationCase("middle-true", True, 50.0, 20.0, 80.0, True),
            EvaluationCase("middle-false", False, 50.0, 20.0, 80.0, False),
            EvaluationCase("upper-equality", False, 80.0, 20.0, 80.0, True),
            EvaluationCase("lower-equality", True, 20.0, 20.0, 80.0, False),
        )
        task = ThresholdTask(
            "library-task",
            "two_threshold_boolean_state_retention",
            20.0,
            80.0,
            self.public,
        )
        children = breed_children(task, ("threshold-parent", "memory-parent"))
        self.ordered = next(
            child
            for child in children
            if child.mutation_family == MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value
        )
        self.high_only = next(
            child
            for child in children
            if child.mutation_family == MutationFamily.HIGH_THRESHOLD_ONLY.value
        )
        self.verifier = HiddenVerifier(hidden)

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def test_verified_gold_creates_edge_and_raises_only_its_family_prior(self) -> None:
        verification = self.verifier.verify(self.ordered)
        gold = self.ordered.transition(ChildStatus.GOLD, reason="hidden pass")

        with LearningLibrary(self.db_path) as library:
            library.record_outcome(
                gold,
                verification,
                public_evaluation=evaluate_cases(self.ordered, self.public),
                selection_hidden_accesses=0,
            )
            priors = library.family_priors(gold.problem_family)

            self.assertEqual(len(library.lineage_edges()), 1)
            self.assertEqual(
                priors[MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value],
                2,
            )
            for family in MutationFamily:
                if family is not MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION:
                    self.assertEqual(priors[family.value], 1)

    def test_scar_creates_no_edge_and_does_not_raise_prior(self) -> None:
        verification = self.verifier.verify(self.high_only)
        scar = self.high_only.transition(ChildStatus.SCAR, reason="hidden failure")

        with LearningLibrary(self.db_path) as library:
            library.record_outcome(
                scar,
                verification,
                public_evaluation=evaluate_cases(self.high_only, self.public),
                selection_hidden_accesses=0,
            )

            self.assertEqual(library.lineage_edges(), [])
            self.assertEqual(
                library.family_priors(scar.problem_family)[scar.mutation_family],
                1,
            )

    def test_nonterminal_and_hidden_failing_gold_are_refused(self) -> None:
        failed_verification = self.verifier.verify(self.high_only)
        false_gold = self.high_only.transition(ChildStatus.GOLD, reason="incorrect promotion")

        with LearningLibrary(self.db_path) as library:
            with self.assertRaisesRegex(AdmissionError, "terminal"):
                library.record_outcome(
                    self.ordered,
                    None,
                    public_evaluation=evaluate_cases(self.ordered, self.public),
                    selection_hidden_accesses=0,
                )
            with self.assertRaisesRegex(AdmissionError, "hidden verification"):
                library.record_outcome(
                    false_gold,
                    failed_verification,
                    public_evaluation=evaluate_cases(self.high_only, self.public),
                    selection_hidden_accesses=0,
                )

            self.assertEqual(library.outcomes(), [])

    def test_database_triggers_block_outcome_update_and_delete(self) -> None:
        scar = self.high_only.transition(ChildStatus.SCAR, reason="public failure")
        with LearningLibrary(self.db_path) as library:
            library.record_outcome(
                scar,
                None,
                public_evaluation=evaluate_cases(self.high_only, self.public),
                selection_hidden_accesses=0,
            )

        connection = sqlite3.connect(self.db_path)
        try:
            with self.assertRaisesRegex(sqlite3.DatabaseError, "immutable"):
                connection.execute("UPDATE outcomes SET status = 'GOLD'")
            with self.assertRaisesRegex(sqlite3.DatabaseError, "immutable"):
                connection.execute("DELETE FROM outcomes")
        finally:
            connection.close()

    def test_reopening_database_preserves_outcomes_and_priors(self) -> None:
        verification = self.verifier.verify(self.ordered)
        gold = self.ordered.transition(ChildStatus.GOLD, reason="hidden pass")
        with LearningLibrary(self.db_path) as library:
            library.record_outcome(
                gold,
                verification,
                public_evaluation=evaluate_cases(self.ordered, self.public),
                selection_hidden_accesses=0,
            )

        with LearningLibrary(self.db_path) as reopened:
            outcomes = reopened.outcomes()
            priors = reopened.family_priors(gold.problem_family)

        self.assertEqual(len(outcomes), 1)
        self.assertEqual(outcomes[0]["lineage_sha256"], gold.lineage_sha256)
        self.assertEqual(priors[gold.mutation_family], 2)

    def test_tampered_child_identity_cannot_create_wrong_family_prior(self) -> None:
        verification = self.verifier.verify(self.ordered)
        gold = self.ordered.transition(ChildStatus.GOLD, reason="hidden pass")
        tampered = replace(gold, mutation_family=MutationFamily.HIGH_THRESHOLD_ONLY.value)

        with LearningLibrary(self.db_path) as library:
            with self.assertRaisesRegex(AdmissionError, "identity"):
                library.record_outcome(
                    tampered,
                    verification,
                    public_evaluation=evaluate_cases(self.ordered, self.public),
                    selection_hidden_accesses=0,
                )

            self.assertEqual(library.outcomes(), [])
            self.assertEqual(library.lineage_edges(), [])
            self.assertTrue(all(value == 1 for value in library.family_priors(gold.problem_family).values()))

    def test_gold_requires_public_pass_and_zero_hidden_selection_access(self) -> None:
        verification = self.verifier.verify(self.ordered)
        gold = self.ordered.transition(ChildStatus.GOLD, reason="hidden pass")
        failed_public = evaluate_cases(self.high_only, self.public)

        with LearningLibrary(self.db_path) as library:
            with self.assertRaisesRegex(AdmissionError, "public"):
                library.record_outcome(
                    gold,
                    verification,
                    public_evaluation=failed_public,
                    selection_hidden_accesses=0,
                )
            with self.assertRaisesRegex(AdmissionError, "selection"):
                library.record_outcome(
                    gold,
                    verification,
                    public_evaluation=evaluate_cases(self.ordered, self.public),
                    selection_hidden_accesses=1,
                )

            self.assertEqual(library.outcomes(), [])
            self.assertEqual(library.lineage_edges(), [])

    def test_database_rejects_direct_lineage_edge_for_scar(self) -> None:
        scar = self.high_only.transition(ChildStatus.SCAR, reason="public failure")
        with LearningLibrary(self.db_path) as library:
            library.record_outcome(
                scar,
                None,
                public_evaluation=evaluate_cases(self.high_only, self.public),
                selection_hidden_accesses=0,
            )

        connection = sqlite3.connect(self.db_path)
        try:
            with self.assertRaisesRegex(sqlite3.DatabaseError, "verified GOLD"):
                connection.execute(
                    """
                    INSERT INTO lineage_edges (
                        lineage_sha256, child_id, problem_family,
                        mutation_family, parent_ids_json
                    ) VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        scar.lineage_sha256,
                        scar.child_id,
                        scar.problem_family,
                        scar.mutation_family,
                        "[]",
                    ),
                )
        finally:
            connection.close()

        with LearningLibrary(self.db_path) as library:
            self.assertEqual(library.lineage_edges(), [])
            self.assertEqual(library.family_priors(scar.problem_family)[scar.mutation_family], 1)


if __name__ == "__main__":
    unittest.main()
