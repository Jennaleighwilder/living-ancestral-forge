from __future__ import annotations

import hashlib
import io
import json
import os
import subprocess
import sys
from copy import deepcopy
import tempfile
import unittest
import zipfile
from pathlib import Path

from chimera_foundry.mirror_gift import (
    PINNED_MIRROR_ENGINE_DIGEST,
    compile_mirror_wren_gift,
)
from ancestral_forge.run_contracts import FeedRequestV1
from ancestral_forge.replay import semantic_seal
from ancestral_forge.web_runtime import build_web_run
from chimera_foundry.gift_manifest import verify_gift
from chimera_foundry.mirror_dossier import MIRROR_DYAD_ROOMS, verify_mirror_dossier


def _digest(value: object) -> str:
    raw = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
    return "sha256:" + hashlib.sha256(raw).hexdigest()


def _terminal_event(events: list[dict], room: int) -> dict:
    priorities = {
        1: ("run.opened", "task.declared"),
        2: ("children.ranked",),
        3: ("public.case_failed", "public.case_passed"),
        4: ("hidden.access_consumed",),
        5: ("rollback.restored",),
        6: ("lineage.edge_created", "admission.aborted", "admission.prepared"),
        7: ("manifest.sealed",),
    }
    for event_type in priorities[room]:
        for event in reversed(events):
            if event["event_type"] == event_type:
                return event
    raise AssertionError(f"test fixture has no terminal event for room {room}")


def _observations(run) -> list[dict[str, object]]:
    rows = []
    for room in MIRROR_DYAD_ROOMS:
        terminal = _terminal_event(run.response["events"], room.room)
        event_id = semantic_seal(terminal)["event_id"] if room.room == 7 else terminal["event_id"]
        rows.append({
            "room": room.room,
            "questionId": room.key,
            "questionText": room.question,
            "answerText": (
                f"Room {room.room} answer preserves the exact human observation, names the collaboration pattern, "
                "and records the condition under which the exchange changed."
            ),
            "eventId": event_id,
        })
    return rows


def _reflection_batch(run, observations: list[dict[str, object]]) -> dict[str, object]:
    semantic_head = semantic_seal(run.response["events"][-1])["event_hash"]
    author = _digest({
        "schema": "chimera_foundry.mirror_reflection_author/v1",
        "requestedModelId": "openai/gpt-5.4",
        "requestedProviderId": "openai",
        "protocol": "mirror_dyad_phase_two/v1",
        "privacy": {"zeroDataRetention": True, "disallowPromptTraining": True},
    })
    unsigned = {
        "schema": "chimera_foundry.mirror_reflection_batch/v1",
        "runId": run.response["run_id"],
        "eventChainHead": semantic_head,
        "observationsDigest": _digest(observations),
        "protocol": "mirror_dyad_phase_two/v1",
        "authorIdentityDigest": author,
        "model": {
            "requestedModelId": "openai/gpt-5.4",
            "requestedProviderId": "openai",
            "responseModelId": "gpt-5.4-2026-03-05",
            "responseId": "gateway-response-fixture",
            "generatedAt": "2026-12-05T03:00:00.000Z",
            "inputTokens": 3200,
            "outputTokens": 2100,
            "zeroDataRetentionRequired": True,
            "promptTrainingDisallowed": True,
        },
        "reflections": [
            {
                "room": row["room"],
                "openingQuote": f"Room {row['room']} answer",
                "surfaceTruth": f"The answer explicitly names the collaboration pattern in Room {row['room']}.",
                "sensoryMetaphor": "The exchange moves like a hinged door that can close without trapping either side.",
                "hiddenCost": "When evidence arrives after interpretation, repair work replaces forward motion.",
                "riskIfUnchanged": "The next collaboration may repeat the same rupture without the recorded repair condition.",
                "symbols": ["mirror", "threshold"],
                "confidenceBp": 7600,
                "narrativeParagraphs": [
                    [
                        f"Room {row['room']} answer preserves the exact language.",
                        "It names a visible pattern.",
                        "The pattern remains an observation.",
                        "It is not turned into a diagnosis.",
                    ],
                    [
                        "A mirror holds the explicit statement.",
                        "A threshold marks the choice point.",
                        "The hidden cost remains an interpretation.",
                        "The future risk remains conditional.",
                    ],
                ],
            }
            for row in observations
        ],
        "collaborationContract": [
            {
                "claimId": "receipts_before_interpretation",
                "classification": "USER_DECLARED",
                "statement": "Show the evidence receipt before offering an interpretation.",
                "evidenceRooms": [1, 5],
                "confidenceBp": 10000,
            }
        ],
    }
    return {**unsigned, "batchDigest": _digest(unsigned)}


class MirrorGiftCompilerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.web_run = build_web_run(FeedRequestV1(34, "fixed"))
        cls.observations = _observations(cls.web_run)
        cls.batch = _reflection_batch(cls.web_run, cls.observations)

    def test_compiles_the_real_model_read_and_sealed_run_into_one_verified_wren_gift(self) -> None:
        artifact = compile_mirror_wren_gift(
            run=self.web_run,
            observations=self.observations,
            reflection_batch=self.batch,
            human_subject_token=_digest({"subject": "test-human"}),
            consent={
                "displayed_before_capture": True,
                "verbatim_export_authorized": True,
                "derived_export_authorized": True,
                "ai_handoff_authorized": True,
            },
        )

        self.assertTrue(artifact.filename.endswith(".wren-gift"))
        self.assertEqual(artifact.archive_sha256, "sha256:" + hashlib.sha256(artifact.archive_bytes).hexdigest())
        self.assertRegex(artifact.gift_root_digest, r"^sha256:[0-9a-f]{64}$")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with zipfile.ZipFile(io.BytesIO(artifact.archive_bytes)) as archive:
                archive.extractall(root)
            gift = verify_gift(root)
            self.assertTrue(gift.verified, gift.errors)
            self.assertEqual(gift.gift_root_digest, artifact.gift_root_digest)
            dossier = json.loads((root / "mirror" / "dossier.json").read_text(encoding="utf-8"))
            dossier_check = verify_mirror_dossier(dossier)
            self.assertTrue(dossier_check.verified, dossier_check.errors)
            self.assertEqual(dossier["run_id"], self.web_run.response["run_id"])
            semantic_head = semantic_seal(self.web_run.response["events"][-1])["event_hash"]
            self.assertEqual(dossier["event_chain_head"], "sha256:" + semantic_head)
            gift_manifest = json.loads((root / "GIFT_MANIFEST.json").read_text(encoding="utf-8"))
            self.assertEqual(gift_manifest["event_chain_head"], "sha256:" + semantic_head)
            self.assertEqual(dossier["engine_identity_digest"], PINNED_MIRROR_ENGINE_DIGEST)
            self.assertEqual(dossier["handoff"]["continuation_mode"], "DESCENDANT_ONLY")
            self.assertEqual((root / "mirror" / "engine.py").read_bytes(), Path(
                "src/chimera_foundry/vendor/mirror_protocol_features_20261204.py"
            ).read_bytes())
            self.assertEqual((root / "forge" / "verified-bundle.zip").read_bytes(), self.web_run.archive_bytes)
            self.assertEqual(
                "sha256:" + hashlib.sha256((root / "forge" / "verified-bundle.zip").read_bytes()).hexdigest(),
                "sha256:" + self.web_run.archive_sha256,
            )
            with zipfile.ZipFile(root / "forge" / "specimen.zip") as specimen:
                sealed = json.loads(specimen.read("run-bundle.json"))
            self.assertEqual(sealed["run_id"], self.web_run.response["run_id"])
            self.assertEqual(sealed["event_chain_head"], self.web_run.response["bundle"]["event_chain_head"])

    def test_rejects_a_batch_whose_model_receipt_does_not_match_the_configured_author_identity(self) -> None:
        batch = deepcopy(self.batch)
        batch["model"]["requestedModelId"] = "other/model"
        batch["batchDigest"] = _digest({key: value for key, value in batch.items() if key != "batchDigest"})

        with self.assertRaisesRegex(ValueError, "author identity"):
            compile_mirror_wren_gift(
                run=self.web_run,
                observations=self.observations,
                reflection_batch=batch,
                human_subject_token=_digest({"subject": "test-human"}),
                consent={
                    "displayed_before_capture": True,
                    "verbatim_export_authorized": True,
                    "derived_export_authorized": True,
                    "ai_handoff_authorized": True,
                },
            )

    def test_rejects_a_reflection_batch_bound_to_the_physical_sqlite_manifest_head(self) -> None:
        batch = deepcopy(self.batch)
        batch["eventChainHead"] = self.web_run.response["bundle"]["event_chain_head"]
        batch["batchDigest"] = _digest({key: value for key, value in batch.items() if key != "batchDigest"})

        with self.assertRaisesRegex(ValueError, "reflection batch cites another event chain"):
            compile_mirror_wren_gift(
                run=self.web_run,
                observations=self.observations,
                reflection_batch=batch,
                human_subject_token=_digest({"subject": "test-human"}),
                consent={
                    "displayed_before_capture": True,
                    "verbatim_export_authorized": True,
                    "derived_export_authorized": True,
                    "ai_handoff_authorized": True,
                },
            )

    def test_rejects_a_batch_bound_to_another_gateway_provider(self) -> None:
        batch = deepcopy(self.batch)
        batch["model"]["requestedProviderId"] = "azure"
        batch["authorIdentityDigest"] = _digest({
            "schema": "chimera_foundry.mirror_reflection_author/v1",
            "requestedModelId": batch["model"]["requestedModelId"],
            "requestedProviderId": "azure",
            "protocol": "mirror_dyad_phase_two/v1",
            "privacy": {"zeroDataRetention": True, "disallowPromptTraining": True},
        })
        batch["batchDigest"] = _digest({key: value for key, value in batch.items() if key != "batchDigest"})

        with self.assertRaisesRegex(ValueError, "configured provider"):
            compile_mirror_wren_gift(
                run=self.web_run,
                observations=self.observations,
                reflection_batch=batch,
                human_subject_token=_digest({"subject": "test-human"}),
                consent={
                    "displayed_before_capture": True,
                    "verbatim_export_authorized": True,
                    "derived_export_authorized": True,
                    "ai_handoff_authorized": True,
                },
            )

    def test_rejects_an_answer_bound_to_another_rooms_event(self) -> None:
        observations = deepcopy(self.observations)
        observations[0]["eventId"] = observations[1]["eventId"]

        with self.assertRaisesRegex(ValueError, "room 1 answer is not bound"):
            compile_mirror_wren_gift(
                run=self.web_run,
                observations=observations,
                reflection_batch=self.batch,
                human_subject_token=_digest({"subject": "test-human"}),
                consent={
                    "displayed_before_capture": True,
                    "verbatim_export_authorized": True,
                    "derived_export_authorized": True,
                    "ai_handoff_authorized": True,
                },
            )

    def test_rejects_room_seven_bound_to_the_physical_sqlite_manifest_identity(self) -> None:
        observations = deepcopy(self.observations)
        observations[6]["eventId"] = _terminal_event(self.web_run.response["events"], 7)["event_id"]
        batch = _reflection_batch(self.web_run, observations)

        with self.assertRaisesRegex(ValueError, "room 7 answer is not bound"):
            compile_mirror_wren_gift(
                run=self.web_run,
                observations=observations,
                reflection_batch=batch,
                human_subject_token=_digest({"subject": "test-human"}),
                consent={
                    "displayed_before_capture": True,
                    "verbatim_export_authorized": True,
                    "derived_export_authorized": True,
                    "ai_handoff_authorized": True,
                },
            )

    def test_rejects_reflection_content_changed_after_the_model_receipt(self) -> None:
        batch = deepcopy(self.batch)
        batch["reflections"][0]["surfaceTruth"] = "Rewritten after generation."

        with self.assertRaisesRegex(ValueError, "batch digest"):
            compile_mirror_wren_gift(
                run=self.web_run,
                observations=self.observations,
                reflection_batch=batch,
                human_subject_token=_digest({"subject": "test-human"}),
                consent={
                    "displayed_before_capture": True,
                    "verbatim_export_authorized": True,
                    "derived_export_authorized": True,
                    "ai_handoff_authorized": True,
                },
            )

    def test_refuses_portable_handoff_without_separate_ai_handoff_consent(self) -> None:
        with self.assertRaisesRegex(ValueError, "explicit capture and handoff authorization"):
            compile_mirror_wren_gift(
                run=self.web_run,
                observations=self.observations,
                reflection_batch=self.batch,
                human_subject_token=_digest({"subject": "test-human"}),
                consent={
                    "displayed_before_capture": True,
                    "verbatim_export_authorized": True,
                    "derived_export_authorized": True,
                    "ai_handoff_authorized": False,
                },
            )

    def test_archive_is_byte_deterministic_for_the_same_verified_inputs(self) -> None:
        arguments = {
            "run": self.web_run,
            "observations": self.observations,
            "reflection_batch": self.batch,
            "human_subject_token": _digest({"subject": "test-human"}),
            "consent": {
                "displayed_before_capture": True,
                "verbatim_export_authorized": True,
                "derived_export_authorized": True,
                "ai_handoff_authorized": True,
            },
        }

        first = compile_mirror_wren_gift(**arguments)
        second = compile_mirror_wren_gift(**arguments)

        self.assertEqual(first.archive_bytes, second.archive_bytes)
        self.assertEqual(first.gift_root_digest, second.gift_root_digest)

    def test_gift_embeds_a_clean_room_specimen_the_receiving_ai_can_verify_offline(self) -> None:
        artifact = compile_mirror_wren_gift(
            run=self.web_run,
            observations=self.observations,
            reflection_batch=self.batch,
            human_subject_token=_digest({"subject": "test-human"}),
            consent={
                "displayed_before_capture": True,
                "verbatim_export_authorized": True,
                "derived_export_authorized": True,
                "ai_handoff_authorized": True,
            },
        )

        with tempfile.TemporaryDirectory() as directory:
            gift_root = Path(directory) / "gift"
            specimen_root = Path(directory) / "cold-ai" / "specimen"
            gift_root.mkdir()
            specimen_root.mkdir(parents=True)
            with zipfile.ZipFile(io.BytesIO(artifact.archive_bytes)) as archive:
                archive.extractall(gift_root)
            guide = (gift_root / "forge" / "SPECIMEN_README.md").read_text(encoding="utf-8")
            self.assertIn("python3 verifier/verify.py .", guide)
            with zipfile.ZipFile(gift_root / "forge" / "specimen.zip") as archive:
                archive.extractall(specimen_root)
            result = subprocess.run(
                [sys.executable, "-I", str(specimen_root / "verifier" / "verify.py"), str(specimen_root)],
                check=False,
                capture_output=True,
                text=True,
                cwd=specimen_root.parent,
                env={"PATH": os.environ.get("PATH", ""), "PYTHONNOUSERSITE": "1", "NO_PROXY": "*"},
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            verification = json.loads(result.stdout)
            self.assertEqual(verification["status"], "VERIFIED")
            handoff = json.loads((gift_root / "mirror" / "handoff.json").read_text(encoding="utf-8"))
            self.assertLess(
                handoff["readOrder"].index("forge/SPECIMEN_README.md"),
                handoff["readOrder"].index("mirror/dossier.json"),
            )

if __name__ == "__main__":
    unittest.main()
