from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from stat import S_IMODE

from ancestral_forge.evaluation import EvaluationCase, evaluate_cases
from ancestral_forge.hidden_gate import HiddenAccessError, HiddenVerifier
from ancestral_forge.operators import MutationFamily, ThresholdTask, breed_children
from ancestral_forge.rollback import RollbackGuard, tree_sha256


class HiddenGateTests(unittest.TestCase):
    def setUp(self) -> None:
        public = (
            EvaluationCase("high", False, 80.0, 20.0, 80.0, True),
            EvaluationCase("low", True, 20.0, 20.0, 80.0, False),
        )
        self.hidden = (
            EvaluationCase("middle-true", True, 50.0, 20.0, 80.0, True),
            EvaluationCase("middle-false", False, 50.0, 20.0, 80.0, False),
            EvaluationCase("upper-equality", False, 80.0, 20.0, 80.0, True),
            EvaluationCase("lower-equality", True, 20.0, 20.0, 80.0, False),
        )
        task = ThresholdTask(
            "guard-task",
            "two_threshold_boolean_state_retention",
            20.0,
            80.0,
            public,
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

    def test_public_selection_does_not_touch_hidden_gate(self) -> None:
        verifier = HiddenVerifier(self.hidden)

        self.assertTrue(evaluate_cases(self.ordered, (
            EvaluationCase("high", False, 80.0, 20.0, 80.0, True),
        )).passed)

        self.assertEqual(verifier.total_accesses, 0)
        self.assertEqual(verifier.access_count(self.ordered), 0)

    def test_each_child_receives_exactly_one_hidden_verification(self) -> None:
        verifier = HiddenVerifier(self.hidden)

        ordered_result = verifier.verify(self.ordered)
        high_result = verifier.verify(self.high_only)

        self.assertTrue(ordered_result.passed)
        self.assertFalse(high_result.passed)
        self.assertEqual(ordered_result.access_count, 1)
        self.assertEqual(high_result.access_count, 1)
        self.assertEqual(verifier.total_accesses, 2)

    def test_second_hidden_access_for_same_child_is_refused(self) -> None:
        verifier = HiddenVerifier(self.hidden)
        verifier.verify(self.ordered)

        with self.assertRaisesRegex(HiddenAccessError, "already consumed"):
            verifier.verify(self.ordered)

        self.assertEqual(verifier.access_count(self.ordered), 1)
        self.assertEqual(verifier.total_accesses, 1)


class RollbackGuardTests(unittest.TestCase):
    def seed_tree(self, root: Path) -> str:
        (root / "nested").mkdir()
        (root / "empty-dir").mkdir()
        (root / "keep.txt").write_bytes(b"original\x00bytes")
        (root / "nested" / "delete.txt").write_text("restore me", encoding="utf-8")
        executable = root / "run.sh"
        executable.write_bytes(b"#!/bin/sh\nexit 0\n")
        executable.chmod(0o755)
        return tree_sha256(root)

    def mutate_tree(self, root: Path) -> None:
        (root / "keep.txt").write_text("changed", encoding="utf-8")
        (root / "nested" / "delete.txt").unlink()
        (root / "empty-dir").rmdir()
        (root / "run.sh").chmod(0o644)
        (root / "created" / "deep").mkdir(parents=True)
        (root / "created" / "deep" / "new.txt").write_text("remove me", encoding="utf-8")

    def assert_original_tree(self, root: Path, expected_hash: str) -> None:
        self.assertEqual(tree_sha256(root), expected_hash)
        self.assertEqual((root / "keep.txt").read_bytes(), b"original\x00bytes")
        self.assertEqual((root / "nested" / "delete.txt").read_text(), "restore me")
        self.assertTrue((root / "empty-dir").is_dir())
        self.assertEqual(S_IMODE((root / "run.sh").stat().st_mode), 0o755)
        self.assertFalse((root / "created").exists())

    def test_exception_restores_modified_deleted_and_created_files(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            expected_hash = self.seed_tree(root)
            guard = RollbackGuard(root)

            with self.assertRaisesRegex(RuntimeError, "trial failed"):
                with guard:
                    self.mutate_tree(root)
                    raise RuntimeError("trial failed")

            self.assertTrue(guard.restored)
            self.assertEqual(guard.before_hash, expected_hash)
            self.assertEqual(guard.after_hash, expected_hash)
            self.assert_original_tree(root, expected_hash)

    def test_successful_trial_also_restores_declared_tree_exactly(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            expected_hash = self.seed_tree(root)
            guard = RollbackGuard(root)

            with guard:
                self.mutate_tree(root)

            self.assertTrue(guard.restored)
            self.assertEqual(guard.before_hash, guard.after_hash)
            self.assert_original_tree(root, expected_hash)


if __name__ == "__main__":
    unittest.main()
