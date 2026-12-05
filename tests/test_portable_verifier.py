from __future__ import annotations

import hashlib
import io
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import closing
from pathlib import Path

from ancestral_forge.run_contracts import FeedRequestV1
from ancestral_forge.specimen import build_specimen
from ancestral_forge.web_runtime import build_web_run


def _encoded(value: object) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode() + b"\n"


def _digest(value: object) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def _sha_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _rewrite_specimen_manifest(root: Path, changed: list[str]) -> None:
    path = root / "MANIFEST.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    by_path = {entry["path"]: entry for entry in manifest["files"]}
    for relative in changed:
        raw = (root / relative).read_bytes()
        by_path[relative]["sha256"] = hashlib.sha256(raw).hexdigest()
        by_path[relative]["size_bytes"] = len(raw)
    unsigned = {key: value for key, value in manifest.items() if key != "specimen_root_digest"}
    manifest["specimen_root_digest"] = _digest(unsigned)
    path.write_bytes(_encoded(manifest))


def _run_verifier(root: Path) -> subprocess.CompletedProcess[str]:
    env = {"PATH": os.environ.get("PATH", ""), "PYTHONNOUSERSITE": "1", "NO_PROXY": "*"}
    return subprocess.run(
        [sys.executable, "-I", str(root / "verifier" / "verify.py"), str(root)],
        check=False,
        capture_output=True,
        text=True,
        env=env,
        cwd=Path(tempfile.gettempdir()),
    )


class StandalonePortableVerifierTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._source_tmp = tempfile.TemporaryDirectory()
        cls.bundle = Path(cls._source_tmp.name) / "sealed-run"
        run = build_web_run(FeedRequestV1(34, "fixed"))
        with zipfile.ZipFile(io.BytesIO(run.archive_bytes)) as archive:
            archive.extractall(cls.bundle)

    @classmethod
    def tearDownClass(cls) -> None:
        cls._source_tmp.cleanup()

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        built = Path(self._tmp.name) / "built"
        artifact = build_specimen(self.bundle, built)
        self.root = Path(self._tmp.name) / "clean-room" / "specimen"
        self.root.parent.mkdir()
        with zipfile.ZipFile(io.BytesIO(artifact.archive_bytes)) as archive:
            archive.extractall(self.root)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_verifies_offline_after_clean_room_extraction(self) -> None:
        result = _run_verifier(self.root)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        payload = json.loads(result.stdout)
        self.assertEqual(payload["status"], "VERIFIED")
        self.assertEqual(payload["errors"], [])
        tests = subprocess.run(
            [sys.executable, "-I", "-m", "unittest", "discover", "-s", "tests", "-v"],
            check=False,
            capture_output=True,
            text=True,
            cwd=self.root,
            env={"PATH": os.environ.get("PATH", ""), "PYTHONNOUSERSITE": "1", "NO_PROXY": "*"},
        )
        self.assertEqual(tests.returncode, 0, tests.stdout + tests.stderr)

    def test_rejects_changed_bytes(self) -> None:
        with (self.root / "LIMITATIONS.md").open("ab") as handle:
            handle.write(b"laundered\n")
        result = _run_verifier(self.root)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("inventory digest", result.stdout)

    @unittest.skipUnless(hasattr(os, "symlink"), "symlinks unavailable")
    def test_rejects_a_symlink_before_interpretation(self) -> None:
        os.symlink("README.md", self.root / "borrowed-readme")
        result = _run_verifier(self.root)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("symlink", result.stdout.lower())

    def test_rejects_hash_updated_claim_semantic_laundering(self) -> None:
        fake_event = "sha256:" + "f" * 64
        claims_path = self.root / "CLAIMS.json"
        claims = json.loads(claims_path.read_text(encoding="utf-8"))
        claims["claims"][0]["event_ids"] = [fake_event]
        claims_path.write_bytes(_encoded(claims))

        run_manifest_path = self.root / "run-bundle.json"
        run_manifest = json.loads(run_manifest_path.read_text(encoding="utf-8"))
        claim_entry = next(entry for entry in run_manifest["files"] if entry["path"] == "claims.json")
        claim_entry["sha256"] = _sha_file(claims_path)
        claim_entry["size_bytes"] = claims_path.stat().st_size
        run_manifest_path.write_bytes(_encoded(run_manifest))
        _rewrite_specimen_manifest(self.root, ["CLAIMS.json", "run-bundle.json"])

        result = _run_verifier(self.root)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn("claim event", result.stdout.lower())

    def test_rejects_hash_updated_sqlite_semantic_laundering(self) -> None:
        database = self.root / "reports" / "sqlite" / "fixed-library.sqlite3"
        with closing(sqlite3.connect(database)) as connection:
            connection.execute("DROP TRIGGER outcomes_no_update")
            connection.execute("UPDATE outcomes SET status = 'SCAR' WHERE status = 'GOLD'")
            connection.commit()

        v1_manifest_path = self.root / "receipts" / "v1-manifest.json"
        v1_manifest = json.loads(v1_manifest_path.read_text(encoding="utf-8"))
        v1_manifest["files"]["fixed-library.sqlite3"] = _sha_file(database)
        v1_manifest_path.write_bytes(_encoded(v1_manifest))

        bundle_manifest_path = self.root / "run-bundle.json"
        bundle_manifest = json.loads(bundle_manifest_path.read_text(encoding="utf-8"))
        for relative in ("v1/fixed-library.sqlite3", "v1/manifest.json"):
            entry = next(item for item in bundle_manifest["files"] if item["path"] == relative)
            target = database if relative.endswith("fixed-library.sqlite3") else v1_manifest_path
            entry["sha256"] = _sha_file(target)
            entry["size_bytes"] = target.stat().st_size
        bundle_manifest_path.write_bytes(_encoded(bundle_manifest))
        _rewrite_specimen_manifest(
            self.root,
            [
                "reports/sqlite/fixed-library.sqlite3",
                "receipts/v1-manifest.json",
                "run-bundle.json",
            ],
        )

        result = _run_verifier(self.root)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn("sqlite semantic export", result.stdout.lower())


if __name__ == "__main__":
    unittest.main()
