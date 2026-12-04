import hashlib
import tempfile
import unittest
from dataclasses import asdict
from pathlib import Path

from ancestral_forge.source_inventory import build_source_inventory, verify_source_inventory


class SourceInventoryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.package = self.root / "src/ancestral_forge"
        self.package.mkdir(parents=True)
        self.one = self.package / "a.py"
        self.two = self.package / "nested/b.py"
        self.two.parent.mkdir()
        self.one.write_bytes(b"a = 3\n")
        self.two.write_bytes(b"b = 42\n")

    def test_sorted_unique_portable_inventory_verifies_shipped_bytes(self):
        inventory = build_source_inventory([self.two, self.one, self.two], self.root)
        self.assertEqual([entry.path for entry in inventory.files],
                         ["src/ancestral_forge/a.py", "src/ancestral_forge/nested/b.py"])
        self.assertEqual(inventory.files[0].file_sha256, hashlib.sha256(b"a = 3\n").hexdigest())
        self.assertTrue(verify_source_inventory(inventory, self.root))
        self.two.write_bytes(b"b = 43\n")
        self.assertFalse(verify_source_inventory(inventory, self.root))

    def test_rejects_noncanonical_paths_symlinks_order_and_wire_fields(self):
        outside = self.root / "outside.py"
        outside.write_text("outside = 5\n")
        link = self.package / "escape.py"
        link.symlink_to(outside)
        for path in (outside, link, "../escape.py", "src/ancestral_forge/../../outside.py",
                     "src/ancestral_forge/non-python.txt"):
            with self.subTest(path=path), self.assertRaises((ValueError, OSError)):
                build_source_inventory([path], self.root)
        inventory = asdict(build_source_inventory([self.one, self.two], self.root))
        for change in ({"files": inventory["files"][::-1]}, {"unknown": True},
                       {"files": [dict(inventory["files"][0], path=str(self.one))]},
                       {"files": [dict(inventory["files"][0], line_count=True)]},
                       {"files": [dict(inventory["files"][0], secret="value")]}):
            with self.subTest(change=change):
                self.assertFalse(verify_source_inventory(dict(inventory, **change), self.root))
