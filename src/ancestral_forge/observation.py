"""Per-run causal state and per-trial event context, independent of domain state."""
from __future__ import annotations

import tempfile
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from .events import DomainEventV1, ForgeEventSink, ForgeEventType, HashChainEventRecorder
from .run_contracts import RunEnvelopeV1


@contextmanager
def staged_output(output_dir: Path) -> Iterator[Path]:
    output_dir = Path(output_dir)
    if output_dir.is_symlink() or (
        output_dir.exists() and (not output_dir.is_dir() or any(output_dir.iterdir()))
    ):
        raise FileExistsError(f"experiment output must be empty: {output_dir}")
    output_dir.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output_dir.parent, prefix=".forge-run-") as tmp:
        stage = Path(tmp) / "run"
        yield stage
        # Same-filesystem rename accepts a missing or empty destination. If a
        # concurrent publisher has filled the destination, its run is preserved.
        stage.replace(output_dir)


class RunEventStream:
    def __init__(
        self, run_id: str, recorder: HashChainEventRecorder, *, cause: str | None = None,
        listener: ForgeEventSink | None = None,
    ) -> None:
        self.run_id = run_id
        self.recorder = recorder
        self.cause = cause
        self.listener = listener
        self.failed = False

    @classmethod
    def open(cls, envelope: RunEnvelopeV1, sink: ForgeEventSink) -> RunEventStream:
        if type(sink) is HashChainEventRecorder:
            return cls(envelope.run_id, sink)
        return cls(envelope.run_id, HashChainEventRecorder(envelope), listener=sink)

    @classmethod
    def resume(cls, recorder: HashChainEventRecorder) -> RunEventStream:
        history = recorder.events
        if not history:
            raise ValueError("a direct search requires an already-open event recorder")
        head = history[-1]
        return cls(head.run_id, recorder, cause=head.event_id)

    def fork(self) -> RunEventStream:
        """Begin another task or arm at this domain boundary on the same chronological chain."""
        return RunEventStream(self.run_id, self.recorder, cause=self.cause, listener=self.listener)

    def emit(
        self, event_type: ForgeEventType, payload: dict[str, Any], evidence_refs: Sequence[str],
        caused_by: str | None, source_symbol: object,
    ) -> DomainEventV1 | None:
        if self.failed:
            return None  # Rollback cleanup after a failed append must preserve its exception.
        try:
            cause = self.cause if caused_by is None else caused_by
            event = self.recorder.emit(event_type, payload, evidence_refs, cause, source_symbol)
            # A recorder subclass can discard its return. Its stored append is authoritative.
            if type(self.recorder) is not HashChainEventRecorder or event is None:
                event = self.recorder.events[-1]
            if event.run_id != self.run_id or event.caused_by != cause:
                raise ValueError("recorder did not append to the active run and cause")
            if self.listener is not None:
                self.listener.emit(event_type, payload, evidence_refs, cause, source_symbol)
        except BaseException:
            self.failed = True
            raise
        self.cause = event.event_id
        return event


class TrialEventSink:
    """The attempt ID is available before execution; V1 evidence IDs arrive at PREPARED."""
    def __init__(self, sink: ForgeEventSink, trial_id: str, child_id: str) -> None:
        self.sink = sink
        self.trial_id = trial_id
        self.child_id = child_id
        self._snapshot = None

    def emit(
        self, event_type: ForgeEventType, payload: dict[str, Any], evidence_refs: Sequence[str],
        caused_by: str | None, source_symbol: object,
    ) -> DomainEventV1 | None:
        fields = dict(payload, trial_id=self.trial_id, child_id=self.child_id)
        refs = [f"attempt:{self.trial_id}", *evidence_refs]
        if event_type is ForgeEventType.PUBLIC_CASE_STARTED:
            caused_by = self._snapshot
        event = self.sink.emit(event_type, fields, refs, caused_by, source_symbol)
        if event_type is ForgeEventType.ROLLBACK_SNAPSHOT_CAPTURED and isinstance(self.sink, RunEventStream):
            self._snapshot = self.sink.cause
        return event


def emit_event(
    sink: ForgeEventSink, kind: str, symbol: object, *, refs: Sequence[str] = (),
    caused_by: str | None = None, **payload: Any,
) -> None:
    sink.emit(ForgeEventType(kind), payload, refs, caused_by, symbol)
