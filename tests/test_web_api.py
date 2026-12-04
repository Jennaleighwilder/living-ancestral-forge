import json
import threading
import tomllib
import unittest
import urllib.request
from http.server import HTTPServer
from pathlib import Path

from api.forge_runtime import handler


class WebApiTests(unittest.TestCase):
    def test_vercel_entrypoint_targets_the_stateless_handler(self):
        pyproject = tomllib.loads(Path("pyproject.toml").read_text(encoding="utf-8"))
        self.assertEqual(pyproject["tool"]["vercel"]["entrypoint"], "api.forge_runtime:handler")

    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.origin = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.thread.join()
        cls.server.server_close()

    def test_post_returns_a_sealed_run_and_download_recomputes_its_archive(self):
        request = urllib.request.Request(
            self.origin + "/api/forge_runtime",
            data=json.dumps({"seed": 37, "narrative_focus": "random"}).encode(),
            headers={"content-type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            self.assertEqual(response.status, 200)
            sealed = json.load(response)

        self.assertEqual(sealed["status"], "SEALED")
        self.assertEqual(sealed["bundle"]["run_id"], sealed["run_id"])
        self.assertTrue(sealed["evidence"]["verification"]["valid"])
        with urllib.request.urlopen(self.origin + sealed["download_url"], timeout=30) as response:
            archive = response.read()
            self.assertEqual(response.headers["content-type"], "application/zip")
            self.assertRegex(response.headers["x-forge-sha256"], r"^[0-9a-f]{64}$")
        self.assertEqual(archive[:2], b"PK")


if __name__ == "__main__":
    unittest.main()
