from __future__ import annotations

import base64
import hashlib
import json
import io
import subprocess
import tempfile
import unittest
import zipfile
from copy import deepcopy
from dataclasses import replace
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from chimera_foundry.canonical import canonical_json_bytes
from chimera_foundry.murder_capsule import (
    MurderCapsuleError,
    MurderCapsuleInput,
    append_murder_descendant,
    compile_murder_capsule,
    verify_murder_capsule,
)
from chimera_foundry.gift_manifest import verify_gift
from chimera_foundry.mirror_gift import compile_mirror_wren_gift
from ancestral_forge.run_contracts import FeedRequestV1
from ancestral_forge.web_runtime import build_web_run
from tests.test_mirror_gift import _observations, _reflection_batch


ROOT = Path(__file__).resolve().parents[1]


def _sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def _sign(private_key: Ed25519PrivateKey, payload: dict[str, object]) -> dict[str, object]:
    keyed = {**payload, "key_id": "murder-test-key"}
    receipt_id = "sha256:" + _sha(canonical_json_bytes(keyed))
    signable = {**keyed, "receipt_id": receipt_id}
    return {**signable, "signature": private_key.sign(canonical_json_bytes(signable)).hex()}


class MurderCapsuleTests(unittest.TestCase):
    def setUp(self) -> None:
        self.private_key = Ed25519PrivateKey.generate()
        public_der = self.private_key.public_key().public_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        self.verification_key = {
            "key_id": "murder-test-key",
            "algorithm": "Ed25519",
            "spki_base64": base64.b64encode(public_der).decode("ascii"),
        }
        self.bundle = b"byte-exact verified Forge bundle fixture"
        self.kernel = (ROOT / "kernel" / "dist" / "murder_kernel.wasm").read_bytes()
        self.kernel_manifest = json.loads(
            (ROOT / "kernel" / "dist" / "build-manifest.json").read_text(encoding="utf-8")
        )
        self.rules = (ROOT / "kernel" / "rules" / "voice-rules-v2.json").read_bytes()
        self.provenance = json.loads(
            (ROOT / "kernel" / "rules" / "provenance.json").read_text(encoding="utf-8")
        )
        self.transcript = [
            {
                "label": label,
                "input_sha256": _sha(b"immutable-seed-input"),
                "output_sha256": _sha(f"output-{label}".encode()),
            }
            for label in range(1, 34)
        ]
        transcript_bytes = b"".join(canonical_json_bytes(row) + b"\n" for row in self.transcript)
        kernel_sha = _sha(self.kernel)
        rules_sha = _sha(self.rules)
        chain = "0" * 64
        self.room_receipts: list[dict[str, object]] = []
        for room in range(1, 7):
            next_chain = _sha(f"chain-{room}".encode())
            receipt = _sign(self.private_key, {
                "schema": "murder.receipt/v1",
                "session_id": "sha256:" + "a" * 64,
                "run_id": "sha256:" + "b" * 64,
                "prior_chain_head": chain,
                "chain_head": next_chain,
                "kernel_sha256": kernel_sha,
                "rules_sha256": rules_sha,
                "issued_at": f"2026-12-05T0{room}:00:00.000Z",
                "room": room,
                "attempt": 1,
                "outcome": "ADMITTED",
                "strikes": 0,
                "tumbler_labels": list(range((room - 1) * 5 + 1, room * 5 + 1)) if room < 6 else list(range(26, 33)),
                "input_sha256": self.transcript[0]["input_sha256"],
                "output_sha256": _sha(f"room-{room}".encode()),
                "verified_event_ids": ["sha256:" + f"{room:x}" * 64],
                "forge_replay_checksum": "c" * 64,
                "forge_event_chain_head": "d" * 64,
                "next_room": room + 1,
                "scramble_commitment_sha256": None,
            })
            self.room_receipts.append(receipt)
            chain = next_chain
        self.conductor = _sign(self.private_key, {
            "schema": "murder.receipt/v1",
            "session_id": "sha256:" + "a" * 64,
            "run_id": "sha256:" + "b" * 64,
            "prior_chain_head": chain,
            "chain_head": _sha(b"conductor-chain"),
            "kernel_sha256": kernel_sha,
            "rules_sha256": rules_sha,
            "issued_at": "2026-12-05T07:00:00.000Z",
            "verdict": "HARMONY",
            "room_receipt_ids": [receipt["receipt_id"] for receipt in self.room_receipts],
            "tumbler_transcript_sha256": _sha(transcript_bytes),
            "forge_bundle_sha256": _sha(self.bundle),
            "mirror_dossier_sha256": "e" * 64,
            "proof_layer_sha256": [f"{value:x}" * 64 for value in range(1, 6)],
            "gift_manifest_sha256": "f" * 64,
            "forge_replay_checksum": "c" * 64,
            "forge_event_chain_head": "d" * 64,
        })

    def _input(self, **changes: object) -> MurderCapsuleInput:
        values: dict[str, object] = {
            "original_bundle_bytes": self.bundle,
            "kernel_wasm": self.kernel,
            "kernel_manifest": self.kernel_manifest,
            "rules_bytes": self.rules,
            "rules_provenance": self.provenance,
            "transcript": self.transcript,
            "room_receipts": self.room_receipts,
            "conductor_receipt": self.conductor,
            "render_receipts": (),
            "verification_key": self.verification_key,
        }
        values.update(changes)
        return MurderCapsuleInput(**values)

    def _input_for_run(self, run) -> MurderCapsuleInput:
        run_id = run.response["run_id"]
        rooms: list[dict[str, object]] = []
        for receipt in self.room_receipts:
            body = {key: value for key, value in receipt.items() if key not in {"key_id", "receipt_id", "signature"}}
            body["run_id"] = run_id
            rooms.append(_sign(self.private_key, body))
        conductor_body = {
            key: value for key, value in self.conductor.items() if key not in {"key_id", "receipt_id", "signature"}
        }
        conductor_body["run_id"] = run_id
        conductor_body["forge_bundle_sha256"] = run.archive_sha256
        conductor_body["room_receipt_ids"] = [receipt["receipt_id"] for receipt in rooms]
        conductor = _sign(self.private_key, conductor_body)
        return self._input(
            original_bundle_bytes=run.archive_bytes,
            room_receipts=rooms,
            conductor_receipt=conductor,
        )

    def test_compiles_and_verifies_a_positive_capsule_without_changing_the_bundle(self) -> None:
        original_sha = _sha(self.bundle)
        capsule = compile_murder_capsule(self._input())
        result = verify_murder_capsule(capsule.files, original_bundle_bytes=self.bundle)

        self.assertTrue(result.verified, result.errors)
        self.assertEqual(result.classification, "HARMONY")
        self.assertEqual(_sha(self.bundle), original_sha)
        self.assertEqual(capsule.manifest["original_bundle_sha256"], original_sha)
        self.assertIn("murder/verify.mjs", capsule.files)

    def test_rejects_any_mutation_of_the_original_verified_bundle(self) -> None:
        capsule = compile_murder_capsule(self._input())
        result = verify_murder_capsule(
            capsule.files,
            original_bundle_bytes=self.bundle + b"mutated",
        )

        self.assertFalse(result.verified)
        self.assertIn("original Forge bundle digest", " ".join(result.errors))

    def test_harmony_rejects_missing_rooms_and_reordered_transcript(self) -> None:
        with self.assertRaisesRegex(MurderCapsuleError, "six ordered room receipts"):
            compile_murder_capsule(self._input(room_receipts=self.room_receipts[:-1]))
        reordered = deepcopy(self.transcript)
        reordered[0], reordered[1] = reordered[1], reordered[0]
        with self.assertRaisesRegex(MurderCapsuleError, "transcript labels"):
            compile_murder_capsule(self._input(transcript=reordered))

    def test_rejects_invalid_conductor_signature_and_wrong_kernel_hash(self) -> None:
        conductor = deepcopy(self.conductor)
        conductor["signature"] = "0" * 128
        with self.assertRaisesRegex(MurderCapsuleError, "Conductor signature"):
            compile_murder_capsule(self._input(conductor_receipt=conductor))

        conductor = _sign(self.private_key, {
            **{key: value for key, value in self.conductor.items() if key not in {"key_id", "receipt_id", "signature"}},
            "kernel_sha256": "0" * 64,
        })
        with self.assertRaisesRegex(MurderCapsuleError, "kernel digest"):
            compile_murder_capsule(self._input(conductor_receipt=conductor))

    def test_rejects_an_authentically_signed_but_semantically_forged_harmony(self) -> None:
        receipts = deepcopy(self.room_receipts)
        room_one = {key: value for key, value in receipts[0].items() if key not in {"key_id", "receipt_id", "signature"}}
        room_one["outcome"] = "SCAR"
        receipts[0] = _sign(self.private_key, room_one)
        conductor_body = {
            key: value for key, value in self.conductor.items() if key not in {"key_id", "receipt_id", "signature"}
        }
        conductor_body["room_receipt_ids"] = [receipt["receipt_id"] for receipt in receipts]
        conductor = _sign(self.private_key, conductor_body)

        with self.assertRaisesRegex(MurderCapsuleError, "HARMONY requires every room receipt to be ADMITTED"):
            compile_murder_capsule(self._input(room_receipts=receipts, conductor_receipt=conductor))

    def test_accepts_a_sealed_negative_without_mislabelling_it_harmony(self) -> None:
        conductor_body = {
            key: value for key, value in self.conductor.items() if key not in {"key_id", "receipt_id", "signature"}
        }
        conductor_body["verdict"] = "DISCORD"
        conductor = _sign(self.private_key, conductor_body)
        capsule = compile_murder_capsule(self._input(conductor_receipt=conductor))
        result = verify_murder_capsule(capsule.files, original_bundle_bytes=self.bundle)

        self.assertTrue(result.verified, result.errors)
        self.assertEqual(result.classification, "SEALED_NEGATIVE")

    def test_descendant_evidence_appends_without_rewriting_history(self) -> None:
        capsule = compile_murder_capsule(self._input())
        historical = dict(capsule.files)
        descendant = append_murder_descendant(
            capsule,
            evidence_name="future-observation.json",
            evidence_bytes=canonical_json_bytes({"observation": "new evidence"}),
            recorded_at="2026-12-06T00:00:00.000Z",
        )

        for path, raw in historical.items():
            if path != "murder/capsule-manifest.json":
                self.assertEqual(descendant.files[path], raw, path)
        self.assertEqual(descendant.manifest["parent_capsule_sha256"], capsule.capsule_sha256)
        result = verify_murder_capsule(descendant.files, original_bundle_bytes=self.bundle)
        self.assertTrue(result.verified, result.errors)

    def test_mirror_gift_carries_the_capsule_and_standalone_verifier_without_changing_forge_bytes(self) -> None:
        run = build_web_run(FeedRequestV1(34, "fixed"))
        capsule = compile_murder_capsule(self._input_for_run(run))
        observations = _observations(run)
        gift = compile_mirror_wren_gift(
            run=run,
            observations=observations,
            reflection_batch=_reflection_batch(run, observations),
            human_subject_token="sha256:" + "9" * 64,
            consent={
                "displayed_before_capture": True,
                "verbatim_export_authorized": True,
                "derived_export_authorized": True,
                "ai_handoff_authorized": True,
            },
            murder_capsule=capsule,
        )
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with zipfile.ZipFile(io.BytesIO(gift.archive_bytes)) as archive:
                archive.extractall(root)
            self.assertEqual((root / "forge" / "verified-bundle.zip").read_bytes(), run.archive_bytes)
            verified = verify_gift(root)
            self.assertTrue(verified.verified, verified.errors)
            standalone = subprocess.run(
                ["node", str(root / "murder" / "verify.mjs"), str(root)],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(standalone.returncode, 0, standalone.stdout + standalone.stderr)
            self.assertEqual(json.loads(standalone.stdout)["status"], "VERIFIED")

            with (root / "forge" / "verified-bundle.zip").open("ab") as stream:
                stream.write(b"mutation")
            rejected = verify_gift(root)
            self.assertFalse(rejected.verified)
            self.assertIn("gift byte count mismatch", " ".join(rejected.errors))

    def test_final_murder_gift_is_a_descendant_of_the_exact_preseal(self) -> None:
        run = build_web_run(FeedRequestV1(34, "fixed"))
        observations = _observations(run)
        reflection_batch = _reflection_batch(run, observations)
        consent = {
            "displayed_before_capture": True,
            "verbatim_export_authorized": True,
            "derived_export_authorized": True,
            "ai_handoff_authorized": True,
        }
        parent = compile_mirror_wren_gift(
            run=run,
            observations=observations,
            reflection_batch=reflection_batch,
            human_subject_token="sha256:" + "7" * 64,
            consent=consent,
        )
        capsule_input = self._input_for_run(run)
        conductor_body = {
            key: value
            for key, value in capsule_input.conductor_receipt.items()
            if key not in {"key_id", "receipt_id", "signature"}
        }
        conductor_body["mirror_dossier_sha256"] = parent.dossier_digest.removeprefix("sha256:")
        conductor_body["gift_manifest_sha256"] = parent.gift_root_digest.removeprefix("sha256:")
        capsule = compile_murder_capsule(replace(
            capsule_input,
            conductor_receipt=_sign(self.private_key, conductor_body),
        ))

        final = compile_mirror_wren_gift(
            run=run,
            observations=observations,
            reflection_batch=reflection_batch,
            human_subject_token="sha256:" + "7" * 64,
            consent=consent,
            murder_capsule=capsule,
            parent_gift=parent,
        )

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with zipfile.ZipFile(io.BytesIO(final.archive_bytes)) as archive:
                archive.extractall(root)
            manifest = json.loads((root / "GIFT_MANIFEST.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["generation"], 1)
            self.assertEqual(manifest["parent_gift_digest"], parent.archive_sha256)
            self.assertEqual(
                (root / "lineage" / "parent-preseal.wren-gift").read_bytes(),
                parent.archive_bytes,
            )
            self.assertEqual(
                (root / "lineage" / "parent-manifest.json").read_bytes(),
                parent.manifest_bytes,
            )
            with zipfile.ZipFile(io.BytesIO(parent.archive_bytes)) as parent_archive:
                self.assertEqual(
                    (root / "mirror" / "dossier.json").read_bytes(),
                    parent_archive.read("mirror/dossier.json"),
                )
            verified = verify_gift(root)
            self.assertTrue(verified.verified, verified.errors)

    def test_final_murder_gift_rejects_a_conductor_bound_to_another_preseal(self) -> None:
        run = build_web_run(FeedRequestV1(34, "fixed"))
        observations = _observations(run)
        reflection_batch = _reflection_batch(run, observations)
        consent = {
            "displayed_before_capture": True,
            "verbatim_export_authorized": True,
            "derived_export_authorized": True,
            "ai_handoff_authorized": True,
        }
        parent = compile_mirror_wren_gift(
            run=run,
            observations=observations,
            reflection_batch=reflection_batch,
            human_subject_token="sha256:" + "6" * 64,
            consent=consent,
        )
        capsule = compile_murder_capsule(self._input_for_run(run))

        with self.assertRaisesRegex(ValueError, "Conductor does not bind the parent Mirror dossier"):
            compile_mirror_wren_gift(
                run=run,
                observations=observations,
                reflection_batch=reflection_batch,
                human_subject_token="sha256:" + "6" * 64,
                consent=consent,
                murder_capsule=capsule,
                parent_gift=parent,
            )

    def test_final_murder_gift_rejects_altered_parent_archive_bytes(self) -> None:
        run = build_web_run(FeedRequestV1(34, "fixed"))
        observations = _observations(run)
        reflection_batch = _reflection_batch(run, observations)
        consent = {
            "displayed_before_capture": True,
            "verbatim_export_authorized": True,
            "derived_export_authorized": True,
            "ai_handoff_authorized": True,
        }
        parent = compile_mirror_wren_gift(
            run=run,
            observations=observations,
            reflection_batch=reflection_batch,
            human_subject_token="sha256:" + "5" * 64,
            consent=consent,
        )
        capsule_input = self._input_for_run(run)
        conductor_body = {
            key: value
            for key, value in capsule_input.conductor_receipt.items()
            if key not in {"key_id", "receipt_id", "signature"}
        }
        conductor_body["mirror_dossier_sha256"] = parent.dossier_digest.removeprefix("sha256:")
        conductor_body["gift_manifest_sha256"] = parent.gift_root_digest.removeprefix("sha256:")
        capsule = compile_murder_capsule(replace(
            capsule_input,
            conductor_receipt=_sign(self.private_key, conductor_body),
        ))

        with self.assertRaisesRegex(ValueError, "parent gift archive digest changed"):
            compile_mirror_wren_gift(
                run=run,
                observations=observations,
                reflection_batch=reflection_batch,
                human_subject_token="sha256:" + "5" * 64,
                consent=consent,
                murder_capsule=capsule,
                parent_gift=replace(parent, archive_bytes=parent.archive_bytes + b"tampered"),
            )

    def test_standalone_verifier_accepts_an_honestly_labelled_sealed_negative_gift(self) -> None:
        run = build_web_run(FeedRequestV1(34, "fixed"))
        capsule_input = self._input_for_run(run)
        conductor_body = {
            key: value
            for key, value in capsule_input.conductor_receipt.items()
            if key not in {"key_id", "receipt_id", "signature"}
        }
        conductor_body["verdict"] = "DISCORD"
        capsule = compile_murder_capsule(replace(
            capsule_input,
            conductor_receipt=_sign(self.private_key, conductor_body),
        ))
        observations = _observations(run)
        gift = compile_mirror_wren_gift(
            run=run,
            observations=observations,
            reflection_batch=_reflection_batch(run, observations),
            human_subject_token="sha256:" + "8" * 64,
            consent={
                "displayed_before_capture": True,
                "verbatim_export_authorized": True,
                "derived_export_authorized": True,
                "ai_handoff_authorized": True,
            },
            murder_capsule=capsule,
        )
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with zipfile.ZipFile(io.BytesIO(gift.archive_bytes)) as archive:
                archive.extractall(root)
            verified = verify_gift(root)
            self.assertTrue(verified.verified, verified.errors)
            self.assertEqual(verified.classification, "SEALED_NEGATIVE")
            standalone = subprocess.run(
                ["node", str(root / "murder" / "verify.mjs"), str(root)],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(standalone.returncode, 0, standalone.stdout + standalone.stderr)
            self.assertEqual(json.loads(standalone.stdout)["classification"], "SEALED_NEGATIVE")


if __name__ == "__main__":
    unittest.main()
