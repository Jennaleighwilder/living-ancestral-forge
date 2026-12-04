from __future__ import annotations

import unittest

from ancestral_forge.contracts import CandidateChild, ChildStatus, canonical_sha256


class CanonicalHashTests(unittest.TestCase):
    def test_canonical_sha256_is_order_independent_for_mapping_keys(self) -> None:
        expected = "43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777"

        self.assertEqual(canonical_sha256({"b": 2, "a": 1}), expected)
        self.assertEqual(canonical_sha256({"a": 1, "b": 2}), expected)


class CandidateChildTests(unittest.TestCase):
    def make_child(self, parents: tuple[str, ...] = ("parent-b", "parent-a")) -> CandidateChild:
        return CandidateChild.create(
            problem_family="two_threshold_boolean_state_retention",
            mutation_family="ordered_threshold_state_retention",
            parent_ids=parents,
            source_code="def step(state, signal, low, high): return state",
            invariants=("high activates", "low deactivates", "middle retains state"),
            breakpoints=("boolean state only",),
            falsifier="Any declared case returns the wrong boolean.",
        )

    def test_create_preserves_parent_order_and_nyx_style_blessing(self) -> None:
        child = self.make_child()

        self.assertEqual(child.parent_ids, ("parent-b", "parent-a"))
        self.assertEqual(
            child.void_blessing,
            "9f5b947aafe989eef02830528ac0f8c80e8517519886ef0b18fe606abb8b14ce",
        )
        self.assertEqual(child.status, ChildStatus.CANDIDATE)

    def test_lineage_is_deterministic_and_parent_order_is_significant(self) -> None:
        first = self.make_child()
        same = self.make_child()
        reversed_parents = self.make_child(("parent-a", "parent-b"))

        self.assertEqual(first.lineage_sha256, same.lineage_sha256)
        self.assertEqual(first.child_id, same.child_id)
        self.assertNotEqual(first.lineage_sha256, reversed_parents.lineage_sha256)
        self.assertNotEqual(first.void_blessing, reversed_parents.void_blessing)

    def test_candidate_can_enter_each_declared_terminal_state(self) -> None:
        child = self.make_child()

        for target in (ChildStatus.SCAR, ChildStatus.GOLD, ChildStatus.QUARANTINE):
            with self.subTest(target=target):
                terminal = child.transition(target, reason=f"entered {target.value}")
                self.assertEqual(terminal.status, target)
                self.assertEqual(terminal.terminal_reason, f"entered {target.value}")
                self.assertEqual(terminal.lineage_sha256, child.lineage_sha256)

    def test_terminal_child_cannot_be_rewritten(self) -> None:
        gold = self.make_child().transition(ChildStatus.GOLD, reason="hidden pass")

        with self.assertRaisesRegex(ValueError, "terminal"):
            gold.transition(ChildStatus.SCAR, reason="rewrite")

    def test_transition_rejects_empty_reason_and_candidate_target(self) -> None:
        child = self.make_child()

        with self.assertRaisesRegex(ValueError, "reason"):
            child.transition(ChildStatus.SCAR, reason="")
        with self.assertRaisesRegex(ValueError, "target"):
            child.transition(ChildStatus.CANDIDATE, reason="no change")


if __name__ == "__main__":
    unittest.main()
