from __future__ import annotations

import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from ancestral_forge.cli import main as cli_main
from ancestral_forge.experiment import run_controlled_experiment, verify_experiment
from ancestral_forge.operators import MutationFamily


class ControlledExperimentTests(unittest.TestCase):
    def run_once(self, root: Path, name: str = "run") -> tuple[Path, dict]:
        output = root / name
        report = run_controlled_experiment(output, seed=33)
        return output, report

    def test_training_gold_and_held_out_lineage_control(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output, report = self.run_once(Path(tmp))
            expected_family = MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value
            self.assertEqual(report["training"]["winner_family"], expected_family)
            self.assertEqual(report["training"]["winner_status"], "GOLD")
            self.assertNotEqual(report["training"]["low"], report["held_out"]["low"])
            self.assertNotEqual(report["training"]["high"], report["held_out"]["high"])
            self.assertTrue(
                set(report["training"]["public_case_labels"]).isdisjoint(
                    report["held_out"]["public_case_labels"]
                )
            )
            controls = report["controls"]
            self.assertEqual(
                {controls[name]["candidate_set_sha256"] for name in controls},
                {report["held_out"]["candidate_set_sha256"]},
            )
            self.assertEqual(
                {controls[name]["hidden_case_set_sha256"] for name in controls},
                {report["held_out"]["hidden_case_set_sha256"]},
            )
            self.assertEqual(controls["lineage"]["winner_family"], expected_family)
            self.assertLess(controls["lineage"]["trial_count"], controls["fixed"]["trial_count"])
            self.assertTrue(report["comparison"]["lineage_beats_fixed"])
            self.assertTrue(report["receipt_chain"]["valid"])
            self.assertTrue((output / "manifest.json").exists())

    def test_same_seed_produces_identical_semantic_report(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _, first = self.run_once(root, "first")
            _, second = self.run_once(root, "second")

        self.assertEqual(first, second)

    def test_manifest_hashes_every_declared_artifact_and_detects_tamper(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output, _ = self.run_once(Path(tmp))
            manifest = json.loads((output / "manifest.json").read_text())

            for relative, expected_hash in manifest["files"].items():
                actual = hashlib.sha256((output / relative).read_bytes()).hexdigest()
                self.assertEqual(actual, expected_hash)

            clean = verify_experiment(output)
            self.assertTrue(clean.manifest_valid)
            self.assertTrue(clean.receipt_chain_valid)

            report_path = output / "experiment-report.json"
            report_path.write_text(report_path.read_text() + "\n")
            tampered = verify_experiment(output)

            self.assertFalse(tampered.manifest_valid)
            self.assertIn("experiment-report.json", tampered.errors)
            self.assertTrue(tampered.receipt_chain_valid)

    def test_missing_or_truncated_receipts_make_cli_verification_fail(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            missing_output, _ = self.run_once(root, "missing")
            (missing_output / "receipts.jsonl").unlink()

            missing = verify_experiment(missing_output)
            self.assertFalse(missing.manifest_valid)
            self.assertFalse(missing.receipt_chain_valid)
            self.assertEqual(cli_main(["verify", "--output", str(missing_output)]), 1)

            truncated_output, _ = self.run_once(root, "truncated")
            receipt_path = truncated_output / "receipts.jsonl"
            lines = receipt_path.read_text().splitlines()
            receipt_path.write_text("\n".join(lines[:-1]) + "\n")

            truncated = verify_experiment(truncated_output)
            self.assertFalse(truncated.manifest_valid)
            self.assertFalse(truncated.receipt_chain_valid)
            self.assertEqual(cli_main(["verify", "--output", str(truncated_output)]), 1)

    def test_manifest_must_have_v1_schema_and_complete_inventory(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output, _ = self.run_once(Path(tmp))
            (output / "manifest.json").write_text(
                json.dumps({"schema": "unknown/v9", "files": {}}) + "\n"
            )

            verification = verify_experiment(output)

            self.assertFalse(verification.manifest_valid)
            self.assertIn("manifest.json", verification.errors)
            self.assertEqual(cli_main(["verify", "--output", str(output)]), 1)

    def test_orphan_prepared_admission_fails_semantic_verification(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output, _ = self.run_once(Path(tmp))
            receipt_path = output / "receipts.jsonl"
            rows = [json.loads(line) for line in receipt_path.read_text().splitlines()]
            self.assertEqual(rows[-1]["payload"]["admission_state"], "COMMITTED")
            receipt_path.write_text(
                "\n".join(json.dumps(row, sort_keys=True, separators=(",", ":")) for row in rows[:-1])
                + "\n"
            )

            report_path = output / "experiment-report.json"
            report = json.loads(report_path.read_text())
            report["receipt_chain"] = {
                "valid": True,
                "entries": len(rows) - 1,
                "head_hash": rows[-2]["entry_hash"],
            }
            report_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")

            manifest_path = output / "manifest.json"
            manifest = json.loads(manifest_path.read_text())
            manifest["files"]["receipts.jsonl"] = hashlib.sha256(
                receipt_path.read_bytes()
            ).hexdigest()
            manifest["files"]["experiment-report.json"] = hashlib.sha256(
                report_path.read_bytes()
            ).hexdigest()
            manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")

            verification = verify_experiment(output)

            self.assertTrue(verification.manifest_valid)
            self.assertFalse(verification.receipt_chain_valid)
            self.assertIn("receipts.jsonl", verification.errors)
            self.assertEqual(cli_main(["verify", "--output", str(output)]), 1)


if __name__ == "__main__":
    unittest.main()
