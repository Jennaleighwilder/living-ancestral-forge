from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from ancestral_forge.parity import compare_v1_reports


ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / "artifacts/evolution-one-reference-20261202/experiment-report.json"


class ParityTests(unittest.TestCase):
    def test_parity_compares_complete_canonical_report_bytes(self) -> None:
        report_sha256 = "9df1d91291269cde811caa5785e232184686a47bf3c551f451c50f9d2a222749"
        manifest = REFERENCE.with_name("manifest.json")
        self.assertEqual(
            hashlib.sha256(manifest.read_bytes()).hexdigest(),
            "17a379a725474f3bf25237ac335ce9f9c8bb02267e829dcef5a76e5256d9bc9e",
        )
        with tempfile.TemporaryDirectory() as tmp:
            candidate = Path(tmp) / "candidate.json"
            candidate.write_bytes(REFERENCE.read_bytes())
            result = compare_v1_reports(REFERENCE, candidate)
            self.assertTrue(result.passed)
            self.assertEqual(result.reference_sha256, report_sha256)
            self.assertEqual(result.candidate_sha256, report_sha256)
            self.assertEqual(result.difference_paths, ())
            report = json.loads(candidate.read_bytes())
            report["controls"]["fixed"]["trials"][0]["hidden_access_count"] = True
            report["training"]["public_case_labels"].reverse()
            del report["held_out"]["low"]
            report["extra.key"] = 0
            candidate.write_text(json.dumps(report), encoding="utf-8")
            result = compare_v1_reports(REFERENCE, candidate)
            self.assertFalse(result.passed)
            self.assertNotEqual(result.reference_sha256, result.candidate_sha256)
            self.assertEqual(
                result.difference_paths,
                (
                    "$.controls.fixed.trials[0].hidden_access_count",
                    '$["extra.key"]',
                    "$.held_out.low",
                    "$.training.public_case_labels[0]",
                    "$.training.public_case_labels[1]",
                ),
            )

    def test_cli_rejects_byte_drift_and_reports_deterministic_field_paths(self) -> None:
        raw = REFERENCE.read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            candidate = Path(tmp) / "candidate.json"
            for data, path in (
                (raw + b"\n", "$"),
                (raw.replace(b'"seed": 33', b'"seed": 34'), "$.seed"),
            ):
                with self.subTest(path=path):
                    candidate.write_bytes(data)
                    result = subprocess.run(
                        [sys.executable, "-m", "ancestral_forge.parity",
                         "--reference", str(REFERENCE), "--candidate", str(candidate)],
                        capture_output=True, text=True, check=False,
                    )
                    self.assertNotEqual(result.returncode, 0)
                    self.assertEqual(result.stdout.splitlines(), ["PARITY=FAIL", path])

    def test_invalid_identical_inputs_cannot_pass_as_reports(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "report.json"
            for raw in (
                b"null", b"{}", b'{"schema":"other"}', b"{",
                b'{"schema":"ancestral_program_forge_experiment/v1","x":NaN}',
                b'{"schema":"ancestral_program_forge_experiment/v1","x":1e999}',
                b'{"schema":"ancestral_program_forge_experiment/v1","x":1,"x":2}',
            ):
                with self.subTest(raw=raw):
                    path.write_bytes(raw)
                    self.assertFalse(compare_v1_reports(path, path).passed)

    def test_cli_rejects_identical_incomplete_v1_reports_with_missing_field_paths(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            left, right = Path(tmp) / "reference.json", Path(tmp) / "candidate.json"
            for path in (left, right):
                path.write_text('{"schema":"ancestral_program_forge_experiment/v1"}', encoding="utf-8")
            result = subprocess.run(
                [sys.executable, "-m", "ancestral_forge.parity", "--reference", str(left),
                 "--candidate", str(right)], capture_output=True, text=True, check=False,
            )
            self.assertNotEqual(result.returncode, 0, result.stdout)
            self.assertEqual(
                result.stdout.splitlines(),
                ["PARITY=FAIL", "$.comparison", "$.controls", "$.held_out", "$.problem_family",
                 "$.receipt_chain", "$.seed", "$.training", "$.verified_training_priors"],
            )

    def test_identical_reports_must_include_all_nested_v1_fields_and_trial_rows(self) -> None:
        report = json.loads(REFERENCE.read_bytes())
        del report["comparison"]["lineage_trials"]
        del report["controls"]["random"]
        del report["controls"]["fixed"]["trials"][1]["receipt_hash"]
        report["controls"]["lineage"]["trials"] = []
        report["held_out"]["public_case_labels"][0] = False
        del report["receipt_chain"]["head_hash"]
        report["seed"] = True
        report["training"]["trials"].pop()
        del report["training"]["winner_family"]
        del report["verified_training_priors"]["always_retain"]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "incomplete.json"
            path.write_text(json.dumps(report), encoding="utf-8")
            result = compare_v1_reports(path, path)
        self.assertFalse(result.passed)
        self.assertEqual(result.difference_paths, (
            "$.comparison.lineage_trials",
            "$.controls.fixed.trials[1].receipt_hash",
            "$.controls.lineage.trials",
            "$.controls.random",
            "$.held_out.public_case_labels[0]",
            "$.receipt_chain.head_hash",
            "$.seed",
            "$.training.trials",
            "$.training.winner_family",
            "$.verified_training_priors.always_retain",
        ))

    def test_missing_or_incorrect_version_is_reported_at_schema_field(self) -> None:
        report = json.loads(REFERENCE.read_bytes())
        del report["schema"]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "report.json"
            for fields in ({}, {"schema": "other"}):
                with self.subTest(fields=fields):
                    path.write_text(json.dumps({**report, **fields}), encoding="utf-8")
                    result = compare_v1_reports(path, path)
                    self.assertFalse(result.passed)
                    self.assertEqual(result.difference_paths, ("$.schema",))
