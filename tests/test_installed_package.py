from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TRAINING_COMMITMENT = "b16cf13bd8ddc9dab7b0f9811e57af491c59acfffa0ff31a5801ed5bb24996d3"


class InstalledPackageTests(unittest.TestCase):
    def test_detached_wheel_direct_search_uses_packaged_registration_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "source"
            source.mkdir()
            shutil.copy2(ROOT / "pyproject.toml", source / "pyproject.toml")
            shutil.copytree(ROOT / "src/ancestral_forge", source / "src/ancestral_forge")
            wheelhouse = root / "wheelhouse"
            wheelhouse.mkdir()
            built = subprocess.run(
                [
                    sys.executable, "-m", "pip", "wheel", "--no-deps",
                    "--wheel-dir", str(wheelhouse), str(source),
                ],
                cwd=root,
                capture_output=True,
                text=True,
            )
            self.assertEqual(built.returncode, 0, built.stderr)
            wheel = next(wheelhouse.glob("ancestral_program_forge-*.whl"))
            resource = "ancestral_forge/resources/launch-study-v1.json"
            with zipfile.ZipFile(wheel) as archive:
                self.assertEqual(archive.namelist().count(resource), 1)
                self.assertEqual(
                    archive.read(resource),
                    (ROOT / "src/ancestral_forge/resources/launch-study-v1.json").read_bytes(),
                )
            installed = root / "installed"
            install = subprocess.run(
                [
                    sys.executable, "-m", "pip", "install", "--no-deps",
                    "--target", str(installed), str(wheel),
                ],
                cwd=root,
                capture_output=True,
                text=True,
            )
            self.assertEqual(install.returncode, 0, install.stderr)
            self.assertFalse((installed / "docs").exists())

            detached = root / "detached"
            detached.mkdir()
            script = textwrap.dedent(
                """
                import json
                from pathlib import Path
                from ancestral_forge.events import HashChainEventRecorder, verify_event_chain
                from ancestral_forge.experiment import _fixtures
                from ancestral_forge.hidden_gate import HiddenVerifier
                from ancestral_forge.library import LearningLibrary
                from ancestral_forge.operators import breed_children
                from ancestral_forge.receipts import ReceiptLedger
                from ancestral_forge.run_contracts import FeedRequestV1, RunEnvelopeV1
                from ancestral_forge.trial import RankingStrategy, run_search

                request = FeedRequestV1(33, "fixed")
                envelope = RunEnvelopeV1(request)
                task, hidden, _, _ = _fixtures()
                children = breed_children(task, ("threshold", "memory"))
                verifier = HiddenVerifier(hidden)
                recorder = HashChainEventRecorder(envelope)
                opened = recorder.emit(
                    "run.opened",
                    {
                        "seed": 33,
                        "narrative_focus": "fixed",
                        "request_sha256": envelope.run_id.removeprefix("sha256:"),
                        "environment_id": "evolution-one",
                        "fixture_pack_id": task.task_id,
                        "heldout_commitment_sha256": "0" * 64,
                    },
                    [],
                    None,
                    run_search,
                )
                workspace = Path("workspace")
                workspace.mkdir()
                with LearningLibrary(Path("learning.sqlite3")) as library:
                    result = run_search(
                        task=task,
                        children=children,
                        strategy=RankingStrategy.FIXED,
                        seed=33,
                        priors={},
                        hidden_verifier=verifier,
                        library=library,
                        receipt_ledger=ReceiptLedger(Path("receipts.jsonl")),
                        workspace=workspace,
                        event_sink=recorder,
                        heldout_commitment_sha256=None,
                    )
                commitments = {
                    event.payload["heldout_commitment_sha256"]
                    for event in recorder.events
                    if event.event_type.value.startswith("hidden.")
                }
                print(json.dumps({
                    "winner": result.winner.status.value,
                    "chain_valid": verify_event_chain(recorder.events),
                    "commitments": sorted(commitments),
                    "cwd_has_docs": Path("docs").exists(),
                }, sort_keys=True))
                """
            )
            environment = dict(os.environ)
            environment.update(PYTHONPATH=str(installed), PYTHONNOUSERSITE="1")
            run = subprocess.run(
                [sys.executable, "-S", "-B", "-c", script],
                cwd=detached,
                env=environment,
                capture_output=True,
                text=True,
            )
            self.assertEqual(run.returncode, 0, run.stderr)
            self.assertEqual(
                json.loads(run.stdout),
                {
                    "winner": "GOLD",
                    "chain_valid": True,
                    "commitments": [TRAINING_COMMITMENT],
                    "cwd_has_docs": False,
                },
            )


if __name__ == "__main__":
    unittest.main()
