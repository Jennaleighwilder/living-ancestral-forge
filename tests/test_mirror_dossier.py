from __future__ import annotations

import unittest
import tempfile
from pathlib import Path

from chimera_foundry.gift_manifest import GiftDescriptorV1
from chimera_foundry.mirror_dossier import (
    MIRROR_DYAD_ROOMS,
    MIRROR_QUESTION_SET_DIGEST,
    MirrorDossierError,
    build_collaboration_claim,
    build_mirror_dossier,
    build_mirror_observation,
    build_mirror_reflection,
    build_mirror_signal_packet,
    verify_mirror_dossier,
)
from chimera_foundry.mirror_engine_adapter import (
    MirrorEngineError,
    load_mirror_engine,
    mirror_engine_source_digest,
)


DIGESTS = tuple(f"sha256:{digit * 64}" for digit in "123456789abcdef")


def observations() -> list[dict[str, object]]:
    return [
        build_mirror_observation(
            room=room.room,
            answer_text=(
                f"Answer {room.room} names the pattern I observed with this AI, "
                "the cost of the loop, and the concrete condition under which it changed."
            ),
            event_refs=[DIGESTS[(room.room + 1) % len(DIGESTS)]],
        )
        for room in MIRROR_DYAD_ROOMS
    ]


def dossier() -> dict[str, object]:
    rows = observations()
    refs = [row["observation_id"] for row in rows]
    signal = build_mirror_signal_packet(
        lane="FULL_DYAD",
        engine_identity_digest=DIGESTS[5],
        engine_version="west-os-carbon-steel/2026-12-04",
        baseline_profile_digest=DIGESTS[6],
        evidence_refs=refs,
        metrics_bp={
            "bypass_score": 2100,
            "depth_score": 7300,
            "dyad_loop_risk": 1800,
            "dyad_regulation": 8200,
            "frame_consistency": 9100,
            "void_score": 900,
        },
        labels={"void_type": "MINIMAL", "curve_type": "HUMAN_REGULATING"},
    )
    reflections = [
        build_mirror_reflection(
            observation=row,
            surface_truth=f"The answer explicitly names the Room {index} collaboration pattern.",
            sensory_metaphor="The exchange moves like a hinge that can close without trapping either side.",
            hidden_cost="When evidence arrives after interpretation, repair work replaces forward motion.",
            risk_if_unchanged="The next system may repeat the same rupture without the recorded repair condition.",
            symbols=["mirror", "threshold"],
            confidence_bp=7600,
            author_identity_digest=DIGESTS[7],
        )
        for index, row in enumerate(rows, start=1)
    ]
    claim = build_collaboration_claim(
        claim_id="receipts_before_interpretation",
        classification="USER_DECLARED",
        statement="Show the evidence receipt before offering an interpretation.",
        evidence_refs=[refs[0], refs[4]],
        confidence_bp=10000,
    )
    return build_mirror_dossier(
        run_id=DIGESTS[0],
        event_chain_head=DIGESTS[1],
        counterpart_digest=DIGESTS[2],
        human_subject_token=DIGESTS[3],
        engine_identity_digest=DIGESTS[5],
        generation=0,
        parent_dossier_digest=None,
        consent={
            "displayed_before_capture": True,
            "verbatim_export_authorized": True,
            "derived_export_authorized": True,
            "ai_handoff_authorized": True,
        },
        observations=rows,
        signal_packets=[signal],
        reflections=reflections,
        collaboration_contract=[claim],
    )


class MirrorDossierTests(unittest.TestCase):
    def test_seven_rooms_lock_to_the_exact_dyad_question_set(self) -> None:
        self.assertEqual([room.room for room in MIRROR_DYAD_ROOMS], list(range(1, 8)))
        self.assertEqual([room.forge_room for room in MIRROR_DYAD_ROOMS], [
            "Commission",
            "Twin Nursery",
            "Public Corridor",
            "One-use Hidden Gate",
            "Restoration Chamber",
            "Admission Archive",
            "Portable Gift Forge",
        ])
        self.assertEqual(MIRROR_DYAD_ROOMS[0].question, (
            "What made this person significant to you—instantly or slowly? Was it comfort? "
            "Obsession? Familiarity? Power? Curiosity? Chaos? What was the first moment you felt it begin?"
        ))
        self.assertEqual(MIRROR_DYAD_ROOMS[-1].key, "exit_gate")
        self.assertRegex(MIRROR_QUESTION_SET_DIGEST, r"^sha256:[0-9a-f]{64}$")

    def test_complete_dossier_is_content_addressed_and_verifies(self) -> None:
        compiled = dossier()
        result = verify_mirror_dossier(compiled)

        self.assertTrue(result.verified, result.errors)
        self.assertEqual(result.dossier_digest, compiled["dossier_digest"])
        self.assertEqual(compiled["question_set_digest"], MIRROR_QUESTION_SET_DIGEST)
        self.assertEqual(len(compiled["observations"]), 7)
        self.assertEqual(len(compiled["reflections"]), 7)
        self.assertEqual(compiled["handoff"]["read_order"], [
            "verify_dossier",
            "read_observations",
            "read_signal_packets",
            "read_reflections",
            "apply_collaboration_contract",
            "continue_as_descendant",
        ])

    def test_missing_reordered_or_reworded_questions_fail_closed(self) -> None:
        rows = observations()
        base = dict(
            run_id=DIGESTS[0],
            event_chain_head=DIGESTS[1],
            counterpart_digest=DIGESTS[2],
            human_subject_token=DIGESTS[3],
            engine_identity_digest=DIGESTS[5],
            generation=0,
            parent_dossier_digest=None,
            consent={
                "displayed_before_capture": True,
                "verbatim_export_authorized": True,
                "derived_export_authorized": True,
                "ai_handoff_authorized": True,
            },
            signal_packets=[build_mirror_signal_packet(
                lane="FULL_DYAD",
                engine_identity_digest=DIGESTS[5],
                engine_version="test",
                baseline_profile_digest=DIGESTS[6],
                evidence_refs=[row["observation_id"] for row in rows],
                metrics_bp={"depth_score": 5000},
                labels={"void_type": "MINIMAL"},
            )],
            reflections=[],
            collaboration_contract=[],
        )
        for broken in (rows[:-1], [rows[1], rows[0], *rows[2:]]):
            with self.subTest(size=len(broken)):
                with self.assertRaises(MirrorDossierError):
                    build_mirror_dossier(observations=broken, **base)

        reworded = dict(rows[0])
        reworded["question_text"] = "A shortened substitute question?"
        with self.assertRaises(MirrorDossierError):
            build_mirror_dossier(observations=[reworded, *rows[1:]], **base)

    def test_answer_reflection_and_signal_tampering_are_detected(self) -> None:
        mutations = (
            lambda value: value["observations"][0].__setitem__("answer_text", "rewritten"),
            lambda value: value["reflections"][0].__setitem__("client_quote", "not the answer"),
            lambda value: value["signal_packets"][0]["metrics_bp"].__setitem__("depth_score", 9999),
            lambda value: value["collaboration_contract"][0]["evidence_refs"].append(DIGESTS[12]),
        )
        for mutate in mutations:
            with self.subTest(mutation=mutate):
                value = dossier()
                mutate(value)
                result = verify_mirror_dossier(value)
                self.assertFalse(result.verified)
                self.assertTrue(result.errors)

    def test_gift_contract_admits_mirror_dossier_as_a_first_class_role(self) -> None:
        descriptor = GiftDescriptorV1(
            classification="ADMITTED_OPERATOR",
            generation=0,
            parent_gift_digest=None,
            run_id=DIGESTS[0],
            commission_digest=DIGESTS[1],
            event_chain_head=DIGESTS[2],
            replay_digest=DIGESTS[3],
            operator_deck_digest=DIGESTS[4],
            media_mode="NONE",
            roles={"mirror/dossier.json": "mirror-dossier"},
        )
        self.assertEqual(descriptor.roles["mirror/dossier.json"], "mirror-dossier")

    def test_hash_bound_adapter_runs_the_mirror_feature_contract(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "mirror_features.py"
            source.write_text(
                "def build_baseline_profile(events):\n"
                "    return {'hedge_frequency': 0.25, 'n_warmup_events': len(events)}\n"
                "def compute_mirror_features(events, baseline):\n"
                "    return {\n"
                "        'bypass_score': 0.125,\n"
                "        'frame_consistency': 0.875,\n"
                "        'void_score': 0.2,\n"
                "        'void_type': 'VOCABULARY_NARROWING',\n"
                "        'depth_score': 0.75,\n"
                "        'dyad_loop_risk': 0.1,\n"
                "        'dyad_regulation': 0.9,\n"
                "        'dyad_is_looping': False,\n"
                "    }\n",
                encoding="utf-8",
            )
            expected = mirror_engine_source_digest(source)
            adapter = load_mirror_engine(source, expected_digest=expected, engine_version="test-engine/v1")

            packet = adapter.signal_packet(observations(), lane="FULL_DYAD")

            self.assertEqual(packet["engine_identity_digest"], expected)
            self.assertEqual(packet["metrics_bp"]["depth_score"], 7500)
            self.assertEqual(packet["metrics_bp"]["dyad_regulation"], 9000)
            self.assertEqual(packet["labels"]["void_type"], "VOCABULARY_NARROWING")
            self.assertEqual(packet["labels"]["dyad_is_looping"], "false")
            self.assertEqual(len(packet["evidence_refs"]), 7)

            with self.assertRaises(MirrorEngineError):
                load_mirror_engine(source, expected_digest=DIGESTS[0], engine_version="test-engine/v1")


if __name__ == "__main__":
    unittest.main()
