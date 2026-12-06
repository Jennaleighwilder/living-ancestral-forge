from __future__ import annotations

import hashlib
import io
import json
import tempfile
import threading
import unittest
import urllib.request
import zipfile
from http.server import HTTPServer
from pathlib import Path

from ancestral_forge.run_contracts import FeedRequestV1
from ancestral_forge.web_runtime import build_web_run
from api.runtime import handler
from chimera_foundry.gift_manifest import verify_gift
from chimera_foundry.mirror_gift import compile_mirror_wren_gift
from tests import test_murder_capsule as murder_fixtures
from tests.test_mirror_gift import _digest, _observations, _reflection_batch


class MirrorFinalWebApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.web_run = build_web_run(FeedRequestV1(41, "lineage"))
        cls.observations = _observations(cls.web_run)
        cls.batch = _reflection_batch(cls.web_run, cls.observations)
        cls.preseal = {
            "seed": 41,
            "narrative_focus": "lineage",
            "run_id": cls.web_run.response["run_id"],
            "observations": cls.observations,
            "reflection_batch": cls.batch,
            "human_subject_token": _digest({"subject": "final-api-test-human"}),
            "consent": {
                "displayed_before_capture": True,
                "verbatim_export_authorized": True,
                "derived_export_authorized": True,
                "ai_handoff_authorized": True,
            },
        }
        cls.parent = compile_mirror_wren_gift(
            run=cls.web_run,
            observations=cls.observations,
            reflection_batch=cls.batch,
            human_subject_token=cls.preseal["human_subject_token"],
            consent=cls.preseal["consent"],
        )
        fixture = murder_fixtures.MurderCapsuleTests(
            methodName="test_compiles_and_verifies_a_positive_capsule_without_changing_the_bundle",
        )
        fixture.setUp()
        capsule_input = fixture._input_for_run(cls.web_run)
        conductor_body = {
            key: value
            for key, value in capsule_input.conductor_receipt.items()
            if key not in {"key_id", "receipt_id", "signature"}
        }
        conductor_body["mirror_dossier_sha256"] = cls.parent.dossier_digest.removeprefix("sha256:")
        conductor_body["gift_manifest_sha256"] = cls.parent.gift_root_digest.removeprefix("sha256:")
        conductor = murder_fixtures._sign(fixture.private_key, conductor_body)
        cls.body = {
            "mirror_preseal": cls.preseal,
            "murder": {
                "transcript": capsule_input.transcript,
                "room_receipts": capsule_input.room_receipts,
                "conductor_receipt": conductor,
                "render_receipts": capsule_input.render_receipts,
                "verification_key": capsule_input.verification_key,
            },
        }
        cls.server = HTTPServer(("127.0.0.1", 0), handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.origin = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.thread.join()
        cls.server.server_close()

    def test_compiles_a_verified_generation_one_descendant_from_the_exact_preseal(self) -> None:
        encoded = json.dumps(self.body).encode()
        parts: list[bytes] = []
        contract: tuple[str, ...] | None = None
        part_count = None
        index = 0
        while part_count is None or index < part_count:
            request = urllib.request.Request(
                self.origin + "/api/mirror_final",
                data=encoded,
                headers={"content-type": "application/json", "x-wren-gift-part": str(index)},
                method="POST",
            )
            with urllib.request.urlopen(request, timeout=60) as response:
                chunk = response.read()
                observed = (
                    response.headers["x-wren-gift-sha256"],
                    response.headers["x-wren-gift-root"],
                    response.headers["x-mirror-dossier-sha256"],
                    response.headers["x-parent-wren-gift-sha256"],
                    response.headers["x-parent-wren-gift-root"],
                    response.headers["x-murder-capsule-sha256"],
                    response.headers["x-wren-gift-generation"],
                    response.headers["x-wren-gift-part-count"],
                    response.headers["x-wren-gift-total-bytes"],
                    response.headers["content-disposition"],
                )
                contract = observed if contract is None else contract
                self.assertEqual(observed, contract)
                self.assertEqual(response.headers["x-wren-gift-part-index"], str(index))
                self.assertEqual(
                    response.headers["x-wren-gift-part-sha256"],
                    "sha256:" + hashlib.sha256(chunk).hexdigest(),
                )
                parts.append(chunk)
                part_count = int(response.headers["x-wren-gift-part-count"])
            index += 1

        self.assertIsNotNone(contract)
        self.assertEqual(contract[3], self.parent.archive_sha256)
        self.assertEqual(contract[4], self.parent.gift_root_digest)
        self.assertEqual(contract[6], "1")
        self.assertIn("full-murder-", contract[9])
        archive_bytes = b"".join(parts)
        self.assertEqual(contract[0], "sha256:" + hashlib.sha256(archive_bytes).hexdigest())
        self.assertEqual(int(contract[8]), len(archive_bytes))

        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as archive:
            self.assertEqual(archive.read("lineage/parent-preseal.wren-gift"), self.parent.archive_bytes)
            self.assertIn("murder/capsule-manifest.json", archive.namelist())
            with tempfile.TemporaryDirectory() as directory:
                archive.extractall(directory)
                result = verify_gift(Path(directory))
                self.assertTrue(result.verified, result.errors)


if __name__ == "__main__":
    unittest.main()
