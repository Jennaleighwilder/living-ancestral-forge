from __future__ import annotations

import io
import json
import threading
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
    def test_vercel_runs_the_gift_compiler_with_the_same_bounded_python_contract(self) -> None:
        config = json.loads(Path("vercel.json").read_text(encoding="utf-8"))

        self.assertEqual(config["functions"]["api/mirror_runtime.py"], {
            "maxDuration": 60,
            "excludeFiles": "{docs/**,media-production/**,scripts/**,tests/**,web/**}",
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

    def test_post_recomputes_the_run_and_returns_the_real_wren_gift_archive(self) -> None:
        request = urllib.request.Request(
            self.origin + "/api/mirror_runtime",
            data=json.dumps(self._body()).encode(),
            headers={"content-type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            archive_bytes = response.read()
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers["content-type"], "application/vnd.wrentech.wren-gift+zip")
            self.assertRegex(response.headers["x-wren-gift-sha256"], r"^sha256:[0-9a-f]{64}$")
            self.assertRegex(response.headers["x-wren-gift-root"], r"^sha256:[0-9a-f]{64}$")
            self.assertRegex(response.headers["x-mirror-dossier-sha256"], r"^sha256:[0-9a-f]{64}$")
            self.assertIn(".wren-gift", response.headers["content-disposition"])

        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as archive:
            self.assertIn("GIFT_MANIFEST.json", archive.namelist())
            self.assertIn("forge/verified-bundle.zip", archive.namelist())
            self.assertIn("mirror/dossier.json", archive.namelist())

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
