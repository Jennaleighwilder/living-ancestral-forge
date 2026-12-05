from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import unittest
from pathlib import Path


class ExtractedSpecimenAcceptanceTests(unittest.TestCase):
    def test_standard_library_verifier_accepts_this_exact_extracted_specimen(self) -> None:
        root = Path(__file__).resolve().parents[1]
        shutil.rmtree(root / "tests" / "__pycache__", ignore_errors=True)
        result = subprocess.run(
            [sys.executable, "-I", str(root / "verifier" / "verify.py"), str(root)],
            check=False,
            capture_output=True,
            text=True,
            cwd=root,
            env={"PATH": os.environ.get("PATH", ""), "PYTHONNOUSERSITE": "1", "NO_PROXY": "*"},
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertEqual(payload["status"], "VERIFIED")
        self.assertEqual(payload["errors"], [])


if __name__ == "__main__":
    unittest.main()
