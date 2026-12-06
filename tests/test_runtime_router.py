from __future__ import annotations

import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import HTTPServer

from api.runtime import handler


class RuntimeRouterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = HTTPServer(("127.0.0.1", 0), handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.origin = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.thread.join()
        cls.server.server_close()

    def _invalid_post(self, path: str) -> tuple[int, dict[str, object]]:
        request = urllib.request.Request(
            self.origin + path,
            data=b"{}",
            headers={"content-type": "application/json"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as raised:
            urllib.request.urlopen(request, timeout=5)
        return raised.exception.code, json.load(raised.exception)

    def test_routes_forge_mirror_and_final_gift_to_distinct_bounded_contracts(self) -> None:
        forge_status, forge = self._invalid_post("/api/forge_runtime")
        mirror_status, mirror = self._invalid_post("/api/mirror_runtime")
        final_status, final = self._invalid_post("/api/mirror_final")

        self.assertEqual((forge_status, mirror_status, final_status), (400, 400, 400))
        self.assertEqual(forge["error"], "request must contain only seed and narrative_focus")
        self.assertEqual(mirror["error"], "Mirror gift request fields do not match the handoff contract")
        self.assertEqual(final["error"], "Final gift request fields do not match the handoff contract")

    def test_rejects_unknown_api_paths(self) -> None:
        status, body = self._invalid_post("/api/not-a-runtime")
        self.assertEqual(status, 404)
        self.assertEqual(body, {"error": "runtime route not found"})


if __name__ == "__main__":
    unittest.main()
