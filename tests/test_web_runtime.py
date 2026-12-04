import hashlib
import json
import unittest

from ancestral_forge.run_contracts import FeedRequestV1
from ancestral_forge.web_runtime import build_web_run


class WebRuntimeTests(unittest.TestCase):
    def test_sealed_response_and_archive_are_self_consistent_and_bounded(self):
        result = build_web_run(FeedRequestV1(34, "fixed"))
        response = result.response
        run_id = response["run_id"]

        self.assertEqual(response["status"], "SEALED")
        self.assertEqual(response["request_digest"], run_id.removeprefix("sha256:"))
        self.assertEqual(response["events"][0]["run_id"], run_id)
        self.assertEqual(response["bundle"]["run_id"], run_id)
        self.assertEqual(response["evidence"]["corpus"]["replayState"]["run_id"], run_id)
        self.assertTrue(response["evidence"]["verification"]["valid"])
        self.assertFalse(response["evidence"]["verification"]["errors"])
        self.assertLess(len(json.dumps(response, separators=(",", ":")).encode()), 4_500_000)
        self.assertEqual(result.archive_bytes[:2], b"PK")
        self.assertEqual(result.archive_sha256, hashlib.sha256(result.archive_bytes).hexdigest())


if __name__ == "__main__":
    unittest.main()
