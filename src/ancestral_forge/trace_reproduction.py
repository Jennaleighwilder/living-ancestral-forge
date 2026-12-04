"""Compare the captured pulse sequence with an independent execution of the installed Forge."""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
from functools import lru_cache
from inspect import signature
from pathlib import Path

from .events import HashChainEventRecorder
from .experiment import ExperimentObservation, _run_controlled_experiment
from .hidden_gate import HiddenVerifier
from .run_contracts import FeedRequestV1, RunEnvelopeV1
from .trace import LineTraceCollector


def add_pulse(digest, path, file_sha256, line, event_seq):
    # Canonical package paths have no colon or LF. Include the ordinal to place
    # pre-event pulses and distinguish occurrences of the same event type.
    digest.update(f"{path}:{file_sha256}:{line}:{event_seq}\n".encode("ascii"))


def _worker():
    seed, focus = json.load(sys.stdin)
    envelope = RunEnvelopeV1(FeedRequestV1(seed, focus))
    recorder = HashChainEventRecorder(envelope)
    observation = ExperimentObservation(envelope, recorder, manifest_ref="v1/manifest.json")
    collector = LineTraceCollector(envelope.run_id, recorder)
    signature(HiddenVerifier.verify, follow_wrapped=False)
    collector.run(_run_controlled_experiment, Path("rerun/v1"), seed, observation)
    digest = hashlib.sha256()
    for source, line, context, _ in collector._pulses:
        add_pulse(digest, source.path, source.file_sha256, line, context.seq if context else -1)
    print(digest.hexdigest())


@lru_cache(maxsize=8)
def expected_capture(request: FeedRequestV1, registration: bytes, installed_revision: tuple, scratch: Path) -> str:
    """Cache only rerun-derived observations, keyed by request, registration and installed sources."""
    with tempfile.TemporaryDirectory(prefix="forge-trace-verifier-", dir=scratch) as tmp:
        root = Path(tmp)
        package = Path(__file__).resolve().parent
        for relative, digest in installed_revision:
            raw = (package / relative).read_bytes()
            if hashlib.sha256(raw).hexdigest() != digest:
                raise ValueError("installed verifier source changed during trace reproduction")
            target = root / "src/ancestral_forge" / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(raw)
        study = root / "src/ancestral_forge/resources/launch-study-v1.json"
        if study.read_bytes() != registration:
            raise ValueError("installed registration differs from the checked bundle registration")
        # -I/-S isolate imports from the bundle, environment and site startup.
        bootstrap = ("import sys; sys.path.insert(0, 'src'); "
                     "from ancestral_forge.trace_reproduction import _worker; _worker()")
        result = subprocess.run([sys.executable, "-I", "-S", "-B", "-c", bootstrap], cwd=root,
                                input=json.dumps([request.seed, request.narrative_focus]), text=True,
                                capture_output=True, check=False)
        if result.returncode:
            raise ValueError("installed verifier could not reproduce the Forge trace: " + result.stderr.strip())
        return result.stdout.strip()


def installed_revision():
    package = Path(__file__).resolve().parent
    files = [*package.rglob("*.py"), package / "resources/launch-study-v1.json"]
    return tuple((file.relative_to(package).as_posix(), hashlib.sha256(file.read_bytes()).hexdigest())
                 for file in sorted(files))
