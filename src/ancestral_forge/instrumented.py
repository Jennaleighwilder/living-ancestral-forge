from __future__ import annotations

import shutil
import os
from dataclasses import asdict, dataclass
from inspect import signature
from pathlib import Path
from threading import Event, Thread

from .events import DomainEventV1, HashChainEventRecorder
from .experiment import ExperimentObservation, _run_controlled_experiment
from .hidden_gate import HiddenVerifier
from .observation import staged_output
from .run_contracts import FeedRequestV1, RunEnvelopeV1, canonical_json_bytes
from .source_inventory import TraceAnchorV1
from .trace import LineTraceCollector


_CANONICAL_VERIFY = HiddenVerifier.verify


class _ProgressEventWriter:
    """Publish recorder snapshots from an untraced observer thread."""
    def __init__(self, recorder: HashChainEventRecorder, path: Path) -> None:
        self._recorder = recorder
        self._path = Path(path).absolute()
        self._stop = Event()
        self._thread = Thread(target=self._run, name="forge-progress-writer", daemon=True)
        self._written = 0

    def __enter__(self):
        self._path.parent.mkdir(parents=True, exist_ok=True)
        with self._path.open("xb"):
            pass
        self._thread.start()
        return self

    def _flush(self) -> None:
        events = self._recorder.events
        if self._written >= len(events):
            return
        with self._path.open("ab") as stream:
            for event in events[self._written:]:
                stream.write(canonical_json_bytes(asdict(event)) + b"\n")
            stream.flush()
            os.fsync(stream.fileno())
        self._written = len(events)

    def _run(self) -> None:
        while not self._stop.wait(0.005):
            self._flush()
        self._flush()

    def __exit__(self, exc_type, exc, traceback) -> bool:
        self._stop.set()
        self._thread.join()
        return False


@dataclass(frozen=True)
class InstrumentedRunResult:
    output_dir: Path
    v1_dir: Path
    compat_report_path: Path
    events_path: Path
    commitments_path: Path
    disclosure_path: Path
    run_id: str
    report: dict
    events: tuple[DomainEventV1, ...]
    event_chain_head: str
    commitments: dict
    disclosure: dict
    trace_enabled: bool
    trace_path: Path | None = None
    source_inventory_path: Path | None = None
    trace_anchor: TraceAnchorV1 | None = None

    @property
    def trace_chain_head(self) -> str | None:
        return self.trace_anchor.final_head if self.trace_anchor else None

    @property
    def trace_count(self) -> int | None:
        return self.trace_anchor.record_count if self.trace_anchor else None


def run_instrumented_experiment(
    output_dir: Path, request: FeedRequestV1, trace_enabled: bool = True,
    progress_path: Path | None = None,
) -> InstrumentedRunResult:
    envelope = RunEnvelopeV1(request)
    output_dir = Path(output_dir).absolute()
    recorder = HashChainEventRecorder(envelope)
    observation = ExperimentObservation(envelope, recorder, manifest_ref="v1/manifest.json")
    collector = LineTraceCollector(envelope.run_id, recorder) if trace_enabled else None
    trace_anchor = None
    writer = _ProgressEventWriter(recorder, progress_path) if progress_path is not None else None
    with staged_output(output_dir) as stage:
        v1 = stage / "v1"
        context = writer if writer is not None else _NullContext()
        with context:
            if collector is None:
                report = _run_controlled_experiment(v1, request.seed, observation)
            else:
                # CPython 3.15 materializes this method's annotations on first inspection.
                # Resolve the canonical signature before tracing the domain's signature check.
                signature(_CANONICAL_VERIFY, follow_wrapped=False)
                report = collector.run(_run_controlled_experiment, v1, request.seed, observation)
        events = recorder.events
        (stage / "compat").mkdir()
        sidecars = stage / "observation"
        sidecars.mkdir()
        compat_path = Path("compat/experiment-report.v1.json")
        shutil.copyfile(v1 / "experiment-report.json", stage / compat_path)
        commitments = {key: asdict(value) for key, value in observation.commitments.items()}
        disclosure = observation.disclosure()
        (sidecars / "heldout-commitments.json").write_bytes(canonical_json_bytes(commitments) + b"\n")
        (sidecars / "heldout-disclosure.json").write_bytes(canonical_json_bytes(disclosure) + b"\n")
        with (sidecars / "events.jsonl").open("wb") as handle:
            for event in events:
                handle.write(canonical_json_bytes(asdict(event)) + b"\n")
        if collector is not None:
            trace_anchor = collector.export(sidecars)
    published = output_dir / "observation"
    return InstrumentedRunResult(
        output_dir=output_dir, v1_dir=output_dir / "v1", compat_report_path=output_dir / compat_path,
        events_path=published / "events.jsonl", commitments_path=published / "heldout-commitments.json",
        disclosure_path=published / "heldout-disclosure.json", run_id=envelope.run_id,
        report=report, events=events, event_chain_head=events[-1].event_hash,
        commitments=commitments, disclosure=disclosure, trace_enabled=trace_enabled,
        trace_path=published / "trace.jsonl.gz" if trace_enabled else None,
        source_inventory_path=published / "source-inventory.json" if trace_enabled else None,
        trace_anchor=trace_anchor,
    )


class _NullContext:
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback) -> bool:
        return False
