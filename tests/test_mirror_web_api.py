from __future__ import annotations

import io
import hashlib
import json
import threading
import tomllib
import unittest
import urllib.error
import urllib.request
import zipfile
from http.server import HTTPServer
from pathlib import Path

from ancestral_forge.run_contracts import FeedRequestV1
from ancestral_forge.web_runtime import build_web_run
from api.mirror_runtime import handler
from tests.test_mirror_gift import _digest, _observations, _reflection_batch


class MirrorWebApiTests(unittest.TestCase):
    def test_python_package_declares_the_signature_verifier_dependency(self) -> None:
        pyproject = tomllib.loads(Path("pyproject.toml").read_text(encoding="utf-8"))

        dependencies = pyproject["project"].get("dependencies", [])
        self.assertTrue(
            any(dependency.startswith("cryptography") for dependency in dependencies),
            "the deployed Mirror runtime must install cryptography before importing the Murder capsule",
        )

    def test_vercel_runs_the_gift_compiler_with_the_same_bounded_python_contract(self) -> None:
        config = json.loads(Path("vercel.json").read_text(encoding="utf-8"))

        self.assertEqual(config["functions"]["api/runtime.py"], {
            "maxDuration": 60,
            "excludeFiles": "{docs/**,media/**,media-production/**,scripts/**,tests/**,web/**}",
        })

    @classmethod
    def setUpClass(cls) -> None:
        cls.web_run = build_web_run(FeedRequestV1(41, "lineage"))
        cls.observations = _observations(cls.web_run)
        cls.batch = _reflection_batch(cls.web_run, cls.observations)
        cls.server = HTTPServer(("127.0.0.1", 0), handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.origin = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.thread.join()
        cls.server.server_close()

    def _body(self) -> dict[str, object]:
        return {
            "seed": 41,
            "narrative_focus": "lineage",
            "run_id": self.web_run.response["run_id"],
            "observations": self.observations,
            "reflection_batch": self.batch,
            "human_subject_token": _digest({"subject": "api-test-human"}),
            "consent": {
                "displayed_before_capture": True,
                "verbatim_export_authorized": True,
                "derived_export_authorized": True,
                "ai_handoff_authorized": True,
            },
        }

    def test_post_recomputes_numbered_parts_and_reassembles_the_exact_wren_gift(self) -> None:
        body = json.dumps(self._body()).encode()
        parts: list[bytes] = []
        gift_digest = gift_root = filename = None
        part_count = None
        total_bytes = None
        index = 0
        while part_count is None or index < part_count:
            request = urllib.request.Request(
                self.origin + "/api/mirror_runtime",
                data=body,
                headers={"content-type": "application/json", "x-wren-gift-part": str(index)},
                method="POST",
            )
            with urllib.request.urlopen(request, timeout=60) as response:
                chunk = response.read()
                self.assertEqual(response.status, 200)
                self.assertEqual(response.headers["content-type"], "application/vnd.wrentech.wren-gift-part")
                self.assertLessEqual(len(chunk), 4_000_000)
                self.assertEqual(response.headers["x-wren-gift-part-index"], str(index))
                self.assertEqual(
                    response.headers["x-wren-gift-part-sha256"],
                    "sha256:" + hashlib.sha256(chunk).hexdigest(),
                )
                observed_count = int(response.headers["x-wren-gift-part-count"])
                observed_total = int(response.headers["x-wren-gift-total-bytes"])
                observed_digest = response.headers["x-wren-gift-sha256"]
                observed_root = response.headers["x-wren-gift-root"]
                observed_filename = response.headers["content-disposition"]
                self.assertEqual(
                    response.headers["x-forge-bundle-sha256"],
                    "sha256:" + self.web_run.archive_sha256,
                )
                if part_count is None:
                    part_count, total_bytes = observed_count, observed_total
                    gift_digest, gift_root, filename = observed_digest, observed_root, observed_filename
                self.assertEqual((observed_count, observed_total, observed_digest, observed_root, observed_filename),
                                 (part_count, total_bytes, gift_digest, gift_root, filename))
                parts.append(chunk)
            index += 1

        self.assertGreater(part_count, 1)
        archive_bytes = b"".join(parts)
        self.assertEqual(len(archive_bytes), total_bytes)
        self.assertEqual(gift_digest, "sha256:" + hashlib.sha256(archive_bytes).hexdigest())
        self.assertRegex(gift_root, r"^sha256:[0-9a-f]{64}$")
        self.assertIn(".wren-gift", filename)

        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as archive:
            self.assertIn("GIFT_MANIFEST.json", archive.namelist())
            self.assertIn("forge/verified-bundle.zip", archive.namelist())
            self.assertEqual(archive.read("forge/verified-bundle.zip"), self.web_run.archive_bytes)
            self.assertIn("forge/specimen.zip", archive.namelist())
            self.assertIn("mirror/dossier.json", archive.namelist())

    def test_post_rejects_a_part_index_outside_the_compiled_gift(self) -> None:
        request = urllib.request.Request(
            self.origin + "/api/mirror_runtime",
            data=json.dumps(self._body()).encode(),
            headers={"content-type": "application/json", "x-wren-gift-part": "9999"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(request, timeout=60)
        try:
            self.assertEqual(caught.exception.code, 416)
            self.assertEqual(json.load(caught.exception), {"error": "Mirror gift part is outside the compiled artifact"})
        finally:
            caught.exception.close()

    def test_post_rejects_a_claimed_run_that_does_not_match_recomputation(self) -> None:
        body = self._body()
        body["run_id"] = _digest({"another": "run"})
        request = urllib.request.Request(
            self.origin + "/api/mirror_runtime",
            data=json.dumps(body).encode(),
            headers={"content-type": "application/json"},
            method="POST",
        )

        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(request, timeout=30)
        try:
            self.assertEqual(caught.exception.code, 409)
            self.assertEqual(json.load(caught.exception), {"error": "Mirror gift request does not match the recomputed run"})
        finally:
            caught.exception.close()


if __name__ == "__main__":
    unittest.main()
