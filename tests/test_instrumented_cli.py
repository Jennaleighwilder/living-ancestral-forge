import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stderr, redirect_stdout
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

from ancestral_forge import bundle, cli
from tests.test_bundle import try_bundle_write, write
from tests.test_instrumentation import database_rows


ROOT = Path(__file__).resolve().parents[1]
SEED_33_REPORT_SHA = "9df1d91291269cde811caa5785e232184686a47bf3c551f451c50f9d2a222749"


def command(*args, encoding="utf-8"):
    return subprocess.run(
        [sys.executable, "-m", "ancestral_forge.cli", *map(str, args)],
        cwd=ROOT, env=dict(os.environ, PYTHONPATH=str(ROOT / "src"), PYTHONIOENCODING=encoding),
        capture_output=True,
    )


class InstrumentedCliTests(unittest.TestCase):
    def test_readme_gate_exits_at_first_failed_bundle_command(self):
        fence = chr(96) * 3
        block = (ROOT / "README.md").read_text().split(fence + "sh\n", 1)[1].split(fence, 1)[0]
        shell = 'python3() { echo "$3"; [ "$3" != instrumented-run ]; }\n' + block
        result = subprocess.run(["sh", "-c", shell], env=dict(os.environ, TMPDIR=str(self.root)),
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout.splitlines(), ["instrumented-run"])

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.output = self.root / "bundle"

    def canonical_result(self, raw, *, error=None):
        self.assertTrue(raw.startswith(b"{"), raw)
        result = json.loads(raw)
        self.assertEqual(
            raw, json.dumps(result, sort_keys=True, separators=(",", ":")).encode() + b"\n"
        )
        self.assertEqual(set(result), {"valid", "errors", "run_id", "canonical_payload_sha256", "replay_checksum"})
        self.assertIs(result["valid"], error is None)
        self.assertNotIn(os.fsencode(self.root), raw)
        self.assertEqual(result["errors"], [] if error is None else [error])
        if error:
            for field in ("run_id", "canonical_payload_sha256", "replay_checksum"):
                self.assertIsNone(result[field])
        return result

    def test_seed_33_fresh_run_verifies_and_matches_uninstrumented_v1(self):
        run = command("instrumented-run", "--output", self.output, "--seed", 33)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(run.stderr, b"")
        result = self.canonical_result(run.stdout)
        manifest = json.loads((self.output / "run-bundle.json").read_bytes())
        for key in ("run_id", "replay_checksum", "canonical_payload_sha256"):
            self.assertEqual(result[key], manifest[key])
        self.assertEqual(result["run_id"], "sha256:ba0dfd076143924d78b0058b5bda263dae31ad2009bee8942992727499d580c3")
        self.assertTrue((self.output / "observation/trace.jsonl.gz").is_file())
        verify = command("verify-bundle", "--bundle", self.output, encoding="utf-16")
        self.assertEqual((verify.returncode, verify.stdout, verify.stderr), (0, run.stdout, b""))

        compat = (self.output / "compat/experiment-report.v1.json").read_bytes()
        self.assertEqual(hashlib.sha256(compat).hexdigest(), SEED_33_REPORT_SHA)
        plain = self.root / "plain"
        legacy = command("run", "--output", plain)
        self.assertEqual(legacy.returncode, 0, legacy.stderr)
        self.assertEqual(legacy.stderr, b"")
        self.assertEqual(legacy.stdout.decode(), (
            f"report={plain}/experiment-report.json\nmanifest={plain}/manifest.json\n"
            "receipt_chain=VALID\nmanifest=VALID\nfixed_trials=3 random_trials=3 lineage_trials=1\n"
        ))
        checked = command("verify", "--output", plain)
        self.assertEqual((checked.returncode, checked.stdout, checked.stderr),
                         (0, b"receipt_chain=VALID\nmanifest=VALID\n", b""))
        self.assertEqual(compat, (plain / "experiment-report.json").read_bytes())
        self.assertEqual((self.output / "v1/receipts.jsonl").read_bytes(), (plain / "receipts.jsonl").read_bytes())
        for arm in ("training", "fixed", "random", "lineage"):
            name = f"{arm}-library.sqlite3"
            self.assertEqual(database_rows(self.output / "v1" / name), database_rows(plain / name), arm)

        (self.output / "claims.json").write_bytes(b"{}\n")
        corrupt = command("verify-bundle", "--bundle", self.output)
        self.assertEqual(corrupt.returncode, 1, corrupt.stderr)
        self.canonical_result(corrupt.stdout, error="verification_failed")

    def test_empty_directory_accepts_upper_seed_boundary(self):
        self.output.mkdir()
        run = command("instrumented-run", "--output", self.output, "--seed", 4294967295)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.canonical_result(run.stdout)
        state = json.loads((self.output / "replay-state.json").read_bytes())
        self.assertEqual(state["request"], {"seed": 4294967295, "narrative_focus": "lineage"})

    def test_instrumented_run_binds_a_declared_non_lineage_focus(self):
        run = command(
            "instrumented-run", "--output", self.output, "--seed", 19,
            "--narrative-focus", "fixed",
        )
        self.assertEqual(run.returncode, 0, run.stderr)
        result = self.canonical_result(run.stdout)
        state = json.loads((self.output / "replay-state.json").read_bytes())
        self.assertEqual(state["request"], {"seed": 19, "narrative_focus": "fixed"})
        self.assertEqual(result["run_id"], state["run_id"])

    def test_instrumented_run_streams_the_exact_verified_prefix_and_writes_a_portable_archive(self):
        progress = self.root / "progress.jsonl"
        archive = self.root / "bundle.zip"
        run = command(
            "instrumented-run", "--output", self.output, "--seed", 33,
            "--narrative-focus", "lineage", "--progress-file", progress,
            "--archive", archive,
        )
        self.assertEqual(run.returncode, 0, run.stderr)
        self.canonical_result(run.stdout)
        self.assertEqual(progress.read_bytes(), (self.output / "observation/events.jsonl").read_bytes())
        self.assertTrue(zipfile.is_zipfile(archive))
        extracted = self.root / "download"
        with zipfile.ZipFile(archive) as bundle_zip:
            self.assertIn("run-bundle.json", bundle_zip.namelist())
            self.assertIn("observation/events.jsonl", bundle_zip.namelist())
            self.assertIn("observation/trace.jsonl.gz", bundle_zip.namelist())
            bundle_zip.extractall(extracted)
        self.assertTrue(bundle.verify_run_bundle(extracted).valid)

    def test_invalid_seeds_rejected_before_output_creation(self):
        for seed in ("-1", "4294967296", "True", "1.5", "word"):
            with self.subTest(seed=seed):
                result = command("instrumented-run", "--output", self.output, "--seed", seed)
                self.assertNotEqual(result.returncode, 0)
                self.canonical_result(result.stdout, error="invalid_seed")
                self.assertFalse(self.output.exists())

    def test_malformed_bundle_arguments_emit_canonical_failure_json(self):
        cases = (
            ("instrumented-run", "--output", self.output),
            ("instrumented-run", "--output", self.output, "--seed", "-nan"),
            ("instrumented-run", "--output", self.output, "--seed", "33", "--unknown"),
            ("instrumented-run", "--output", self.output, "--seed", "33", "--narrative-focus", "wrong"),
            ("verify-bundle",),
            ("verify-bundle", "--bundle", self.output, "--unknown"),
            ("--unknown", "verify-bundle", "--bundle", self.output),
        )
        for args in cases:
            with self.subTest(args=args):
                result = command(*args, encoding="utf-16")
                self.assertEqual(result.returncode, 2)
                self.assertTrue(result.stderr)
                self.canonical_result(result.stdout, error="invalid_arguments")
                self.assertFalse(self.output.exists())

    def test_legacy_and_unknown_syntax_errors_and_help_keep_argparse_output(self):
        for args in ((), ("run",), ("verify",), ("unknown", "verify-bundle"),
                     ("run", "--output", "verify-bundle", "--unknown")):
            with self.subTest(args=args):
                result = command(*args)
                self.assertEqual((result.returncode, result.stdout), (2, b""))
                self.assertIn(b"usage:", result.stderr)
        for args in (("--help",), ("--help", "verify-bundle"), ("run", "--help"),
                     ("verify", "--help"), ("instrumented-run", "--help"), ("verify-bundle", "--help")):
            with self.subTest(args=args):
                result = command(*args)
                self.assertEqual((result.returncode, result.stderr), (0, b""))
                self.assertTrue(result.stdout.startswith(b"usage:"))

    def test_nonempty_file_and_symlink_targets_are_preserved(self):
        nonempty, file, target = (self.root / name for name in ("nonempty", "file", "target"))
        nonempty.mkdir()
        (nonempty / "keep").write_bytes(b"original")
        file.write_bytes(b"file bytes")
        target.mkdir()
        link = self.root / "link"
        link.symlink_to(target, target_is_directory=True)
        dangling = self.root / "dangling"
        dangling.symlink_to(self.root / "absent")
        for output in (nonempty, file, link, dangling):
            with self.subTest(output=output):
                result = command("instrumented-run", "--output", output, "--seed", 33)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.canonical_result(result.stdout, error="experiment_failed")
        self.assertEqual(list(nonempty.iterdir()), [nonempty / "keep"])
        self.assertEqual((nonempty / "keep").read_bytes(), b"original")
        self.assertEqual(file.read_bytes(), b"file bytes")
        self.assertEqual(link.readlink(), target)
        self.assertEqual(list(target.iterdir()), [])
        self.assertEqual(dangling.readlink(), self.root / "absent")
        self.assertFalse(dangling.exists())

    def test_missing_bundle_is_a_machine_readable_failure(self):
        result = command("verify-bundle", "--bundle", self.output)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.canonical_result(result.stdout, error="verification_failed")
        self.assertFalse(self.output.exists())

    def assert_run_fails(self, error, output=None):
        with redirect_stdout(io.StringIO()) as stream, redirect_stderr(io.StringIO()):
            try:
                status = cli.main(["instrumented-run", "--output", str(output or self.output), "--seed", "0"])
            except SystemExit as exc:
                status = exc.code
        self.assertEqual(status, 1)
        self.canonical_result(stream.getvalue().encode(), error=error)

    def test_compiler_failure_returns_no_seal_or_success_identity(self):
        with patch.object(bundle, "REPOSITORY_ROOT", self.root / "absent-source"):
            self.assert_run_fails("compilation_failed")
        self.assertFalse((self.output / "run-bundle.json").exists())
        report = json.loads((self.output / "compat/experiment-report.v1.json").read_bytes())
        self.assertEqual(report["seed"], 0)

    def test_run_detects_damage_after_compilation(self):
        compile_run = bundle.compile_run_bundle

        def damage_after_compile(path):
            manifest = compile_run(path)
            (path / "replay-state.json").write_bytes(b"{}\n")
            return manifest

        with patch.object(bundle, "compile_run_bundle", damage_after_compile):
            self.assert_run_fails("verification_failed")
        self.assertTrue((self.output / "run-bundle.json").is_file())

    def test_compilation_must_match_observed_run_and_both_raw_chain_heads(self):
        compile_run = bundle.compile_run_bundle
        for field in ("run_id", "event_chain_head", "trace_chain_head"):
            output = self.root / field

            def mismatched_identity(path):
                actual = compile_run(path)
                digest = "0" * 64
                return replace(actual, **{field: "sha256:" + digest if field == "run_id" else digest})

            with self.subTest(field=field), patch.object(bundle, "compile_run_bundle", mismatched_identity):
                self.assert_run_fails("compilation_failed", output)

    def test_verified_run_is_bound_to_exact_compilation_with_equal_semantic_digests(self):
        compile_run = bundle.compile_run_bundle
        manifests = []

        def publish_equivalent_bundle(path):
            other = self.root / "other"
            shutil.copytree(path, other)
            # The gzip OS header is transport metadata. Changing it preserves every trace row.
            trace = other / "observation/trace.jsonl.gz"
            raw = bytearray(trace.read_bytes())
            raw[9] = 3 if raw[9] == 255 else 255
            trace.write_bytes(raw)
            inventory = other / "observation/source-inventory.json"
            source = json.loads(inventory.read_bytes())
            source["trace_anchor"]["gzip_sha256"] = hashlib.sha256(raw).hexdigest()
            write(inventory, source)
            first, second = compile_run(path), compile_run(other)
            manifests.extend((first, second))
            self.assertTrue(try_bundle_write(path, lambda: shutil.copytree(other, path, dirs_exist_ok=True)))
            return first

        with patch.object(bundle, "compile_run_bundle", publish_equivalent_bundle):
            self.assert_run_fails("verification_failed")
        first, second = manifests
        self.assertEqual(replace(second, files=first.files), first)
        self.assertNotEqual(first.files, second.files)
        self.assertFalse(bundle.verify_run_bundle(self.output, expected_manifest=first).valid)
        self.assertTrue(bundle.verify_run_bundle(self.output, expected_manifest=second).valid)
        verify = command("verify-bundle", "--bundle", self.output)
        self.assertEqual(verify.returncode, 0, verify.stderr)
        self.canonical_result(verify.stdout)
