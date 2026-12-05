from __future__ import annotations

import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from ancestral_forge.run_contracts import FeedRequestV1
from ancestral_forge.specimen import build_specimen
from ancestral_forge.web_runtime import build_web_run


def _sha256(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


class PortableSpecimenBuilderTests(unittest.TestCase):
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
        self.root = Path(self._tmp.name) / "forge-specimen"
        self.artifact = build_specimen(self.bundle, self.root)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_builds_the_exact_offline_specimen_layout(self) -> None:
        required = {
            "README.md",
            "MANIFEST.json",
            "CLAIMS.json",
            "EXPERIMENT.json",
            "LIMITATIONS.md",
            "events.jsonl",
            "trace.jsonl.gz",
            "cue-map.json",
            "replay-state.json",
            "run-bundle.json",
            "PATH_MAP.json",
            "verifier/verify.py",
            "tests/test_specimen.py",
            "prompts/VERIFY_BEFORE_INTERPRETING.md",
            "prompts/COLD_AI_HANDOFF.md",
        }
        observed = {
            path.relative_to(self.root).as_posix()
            for path in self.root.rglob("*")
            if path.is_file()
        }
        self.assertTrue(required.issubset(observed), required - observed)
        self.assertFalse((self.root / "bundle").exists())
        self.assertFalse((self.root / "MEDIA_MANIFEST.json").exists())
        self.assertEqual(self.artifact.filename, f"forge-specimen-{self.artifact.run_id[7:19]}.zip")

    def test_manifest_is_authoritative_for_every_shipped_file(self) -> None:
        manifest = json.loads((self.root / "MANIFEST.json").read_text(encoding="utf-8"))
        entries = manifest["files"]
        paths = [entry["path"] for entry in entries]
        self.assertEqual(paths, sorted(paths))
        self.assertEqual(len(paths), len(set(paths)))
        observed = {
            path.relative_to(self.root).as_posix()
            for path in self.root.rglob("*")
            if path.is_file() and path.name != "MANIFEST.json"
        }
        self.assertEqual(set(paths), observed)
        for entry in entries:
            path = self.root / entry["path"]
            raw = path.read_bytes()
            self.assertFalse(path.is_symlink())
            self.assertEqual(entry["sha256"], _sha256(raw))
            self.assertEqual(entry["size_bytes"], len(raw))
            self.assertRegex(entry["role"], r"^[a-z][a-z0-9-]*$")
        unsigned = {key: value for key, value in manifest.items() if key != "specimen_root_digest"}
        expected = _sha256(json.dumps(unsigned, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode())
        self.assertEqual(manifest["specimen_root_digest"], expected)
        self.assertEqual(self.artifact.specimen_root_digest, expected)

    def test_transport_zip_is_safe_and_byte_deterministic(self) -> None:
        second_root = Path(self._tmp.name) / "second-specimen"
        second = build_specimen(self.bundle, second_root)
        self.assertEqual(self.artifact.archive_bytes, second.archive_bytes)
        self.assertEqual(self.artifact.archive_sha256, _sha256(self.artifact.archive_bytes))
        with zipfile.ZipFile(io.BytesIO(self.artifact.archive_bytes)) as archive:
            names = archive.namelist()
            self.assertEqual(names, sorted(names))
            self.assertEqual(len(names), len(set(names)))
            self.assertTrue(all(not name.startswith("/") and ".." not in Path(name).parts for name in names))


if __name__ == "__main__":
    unittest.main()
