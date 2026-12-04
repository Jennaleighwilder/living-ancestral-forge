from __future__ import annotations

import unittest

from dataclasses import replace

from ancestral_forge.contracts import CandidateChild
from ancestral_forge.evaluation import EvaluationCase, evaluate_cases
from ancestral_forge.operators import MutationFamily, ThresholdTask, breed_children


class BoundedMutationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.public_cases = (
            EvaluationCase("high-activates", False, 80.0, 20.0, 80.0, True),
            EvaluationCase("low-deactivates", True, 20.0, 20.0, 80.0, False),
        )
        self.hidden_cases = (
            EvaluationCase("middle-retains-true", True, 50.0, 20.0, 80.0, True),
            EvaluationCase("middle-retains-false", False, 50.0, 20.0, 80.0, False),
            EvaluationCase("upper-equality-activates", False, 80.0, 20.0, 80.0, True),
            EvaluationCase("lower-equality-deactivates", True, 20.0, 20.0, 80.0, False),
        )
        self.task = ThresholdTask(
            task_id="training-controller",
            problem_family="two_threshold_boolean_state_retention",
            low=20.0,
            high=80.0,
            public_cases=self.public_cases,
        )
        self.children = breed_children(self.task, ("parent-threshold", "parent-memory"))

    def test_breeding_emits_five_families_with_shared_parents(self) -> None:
        self.assertEqual(len(self.children), 5)
        self.assertEqual(
            {child.mutation_family for child in self.children},
            {family.value for family in MutationFamily},
        )
        self.assertEqual(
            {child.parent_ids for child in self.children},
            {("parent-threshold", "parent-memory")},
        )

    def test_public_extremes_admit_only_high_only_and_ordered_retention(self) -> None:
        admitted = {
            child.mutation_family
            for child in self.children
            if evaluate_cases(child, self.public_cases).passed
        }

        self.assertEqual(
            admitted,
            {
                MutationFamily.HIGH_THRESHOLD_ONLY.value,
                MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value,
            },
        )

    def test_hidden_middle_and_equality_cases_admit_only_ordered_retention(self) -> None:
        admitted = {
            child.mutation_family
            for child in self.children
            if evaluate_cases(child, self.hidden_cases).passed
        }

        self.assertEqual(
            admitted,
            {MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value},
        )

    def test_evaluation_records_literal_case_results(self) -> None:
        child = next(
            item
            for item in self.children
            if item.mutation_family == MutationFamily.HIGH_THRESHOLD_ONLY.value
        )

        result = evaluate_cases(child, self.hidden_cases)

        self.assertFalse(result.passed)
        self.assertEqual(result.total, 4)
        self.assertEqual(result.passed_count, 3)
        self.assertEqual(result.cases[0].actual, False)
        self.assertEqual(result.cases[0].expected, True)
        self.assertFalse(result.cases[0].passed)

    def test_unapproved_source_is_rejected_before_execution(self) -> None:
        malformed = CandidateChild.create(
            problem_family=self.task.problem_family,
            mutation_family="malformed_string",
            parent_ids=("parent-threshold",),
            source_code="def step(state, signal, low, high):\n    return 'true'\n",
            invariants=("returns an exact boolean",),
            breakpoints=("bounded fixture",),
            falsifier="Any declared case returns a non-boolean.",
        )

        result = evaluate_cases(malformed, self.public_cases)

        self.assertFalse(result.passed)
        self.assertEqual(result.passed_count, 0)
        self.assertEqual(result.cases[0].error, "unapproved_candidate_source")

    def test_recorded_source_hash_must_match_approved_template(self) -> None:
        ordered = next(
            child
            for child in self.children
            if child.mutation_family == MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value
        )
        tampered = replace(
            ordered,
            source_code="def step(state, signal, low, high):\n    return True\n",
        )

        result = evaluate_cases(tampered, self.hidden_cases)

        self.assertFalse(result.passed)
        self.assertTrue(
            all(case.error == "unapproved_candidate_source" for case in result.cases)
        )


if __name__ == "__main__":
    unittest.main()
