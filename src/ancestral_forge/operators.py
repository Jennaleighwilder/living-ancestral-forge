from __future__ import annotations

import hashlib
from dataclasses import dataclass
from enum import Enum
from typing import TYPE_CHECKING, Callable

from .contracts import CandidateChild

if TYPE_CHECKING:
    from .evaluation import EvaluationCase
    from .events import ForgeEventSink


class MutationFamily(str, Enum):
    HIGH_THRESHOLD_ONLY = "high_threshold_only"
    LOW_THRESHOLD_ONLY = "low_threshold_only"
    ORDERED_THRESHOLD_STATE_RETENTION = "ordered_threshold_state_retention"
    INVERTED_STATE_RETENTION = "inverted_state_retention"
    ALWAYS_RETAIN = "always_retain"


@dataclass(frozen=True)
class ThresholdTask:
    task_id: str
    problem_family: str
    low: float
    high: float
    public_cases: tuple[EvaluationCase, ...]

    def __post_init__(self) -> None:
        if self.low >= self.high:
            raise ValueError("low must be less than high")


_TEMPLATES = {
    MutationFamily.HIGH_THRESHOLD_ONLY: (
        "def step(state, signal, low, high):\n"
        "    return signal >= high\n"
    ),
    MutationFamily.LOW_THRESHOLD_ONLY: (
        "def step(state, signal, low, high):\n"
        "    return signal <= low\n"
    ),
    MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION: (
        "def step(state, signal, low, high):\n"
        "    if signal >= high:\n"
        "        return True\n"
        "    if signal <= low:\n"
        "        return False\n"
        "    return state\n"
    ),
    MutationFamily.INVERTED_STATE_RETENTION: (
        "def step(state, signal, low, high):\n"
        "    if signal >= high:\n"
        "        return False\n"
        "    if signal <= low:\n"
        "        return True\n"
        "    return state\n"
    ),
    MutationFamily.ALWAYS_RETAIN: (
        "def step(state, signal, low, high):\n"
        "    return state\n"
    ),
}


StepFunction = Callable[[bool, float, float, float], bool]


def _high_threshold_only(state: bool, signal: float, low: float, high: float) -> bool:
    return signal >= high


def _low_threshold_only(state: bool, signal: float, low: float, high: float) -> bool:
    return signal <= low


def _ordered_threshold_state_retention(
    state: bool, signal: float, low: float, high: float
) -> bool:
    if signal >= high:
        return True
    if signal <= low:
        return False
    return state


def _inverted_state_retention(
    state: bool, signal: float, low: float, high: float
) -> bool:
    if signal >= high:
        return False
    if signal <= low:
        return True
    return state


def _always_retain(state: bool, signal: float, low: float, high: float) -> bool:
    return state


_IMPLEMENTATIONS: dict[MutationFamily, StepFunction] = {
    MutationFamily.HIGH_THRESHOLD_ONLY: _high_threshold_only,
    MutationFamily.LOW_THRESHOLD_ONLY: _low_threshold_only,
    MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION: _ordered_threshold_state_retention,
    MutationFamily.INVERTED_STATE_RETENTION: _inverted_state_retention,
    MutationFamily.ALWAYS_RETAIN: _always_retain,
}


def approved_step(child: CandidateChild) -> StepFunction | None:
    """Return only an internally defined implementation bound to an exact template."""
    try:
        family = MutationFamily(child.mutation_family)
    except ValueError:
        return None
    template = _TEMPLATES[family]
    expected_sha = hashlib.sha256(template.encode("utf-8")).hexdigest()
    if child.source_code != template or child.source_sha256 != expected_sha:
        return None
    if not child.identity_valid():
        return None
    return _IMPLEMENTATIONS[family]


def is_approved_candidate(child: CandidateChild) -> bool:
    return approved_step(child) is not None


def breed_children(
    task: ThresholdTask,
    parent_ids: tuple[str, ...],
    *,
    event_sink: ForgeEventSink | None = None,
) -> tuple[CandidateChild, ...]:
    invariants = (
        "signal at or above high activates",
        "signal at or below low deactivates",
        "middle band retains prior boolean state",
    )
    children = []
    parents_event = None
    if event_sink is not None:
        from .observation import RunEventStream, emit_event
        if isinstance(event_sink, RunEventStream):
            parents_event = event_sink.cause
    for family in MutationFamily:
        child = CandidateChild.create(
            problem_family=task.problem_family,
            mutation_family=family.value,
            parent_ids=parent_ids,
            source_code=_TEMPLATES[family],
            invariants=invariants,
            breakpoints=("pure boolean state and finite ordered thresholds",),
            falsifier="Any declared public or hidden case returns the wrong boolean.",
        )
        children.append(child)
        if event_sink is not None:
            emit_event(
                event_sink, "child.bred", breed_children, refs=(f"child:{child.child_id}",),
                caused_by=parents_event,
                task_id=task.task_id, child_id=child.child_id, parent_ids=list(child.parent_ids),
                mutation_family=child.mutation_family, source_sha256=child.source_sha256,
                lineage_sha256=child.lineage_sha256, void_blessing=child.void_blessing,
            )
    return tuple(children)
