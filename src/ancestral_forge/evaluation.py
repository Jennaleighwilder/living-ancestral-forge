from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterable

from .contracts import CandidateChild
from .events import ForgeEventSink
from .observation import emit_event
from .operators import approved_step


@dataclass(frozen=True)
class EvaluationCase:
    case_id: str
    state: bool
    signal: float
    low: float
    high: float
    expected: bool


@dataclass(frozen=True)
class CaseResult:
    case_id: str
    expected: bool
    actual: Any
    passed: bool
    error: str | None = None


@dataclass(frozen=True)
class EvaluationResult:
    child_id: str
    lineage_sha256: str
    cases: tuple[CaseResult, ...]

    @property
    def total(self) -> int:
        return len(self.cases)

    @property
    def passed_count(self) -> int:
        return sum(case.passed for case in self.cases)

    @property
    def passed(self) -> bool:
        return bool(self.cases) and self.passed_count == self.total


def evaluate_cases(
    child: CandidateChild,
    cases: Iterable[EvaluationCase],
    *,
    event_sink: ForgeEventSink | None = None,
) -> EvaluationResult:
    """Evaluate cases in order. Only the public caller supplies its observer."""
    declared_cases = tuple(cases)
    step = approved_step(child)
    results: list[CaseResult] = []
    for case in declared_cases:
        if event_sink is not None:
            emit_event(
                event_sink, "public.case_started", evaluate_cases,
                child_id=child.child_id, case_id=case.case_id,
                inputs={"state": case.state, "signal": case.signal, "low": case.low, "high": case.high},
            )
        if step is None:
            result = CaseResult(case.case_id, case.expected, None, False, "unapproved_candidate_source")
        else:
            try:
                actual = step(case.state, case.signal, case.low, case.high)
            except Exception as exc:
                result = CaseResult(case.case_id, case.expected, None, False, type(exc).__name__)
            else:
                if type(actual) is bool:
                    result = CaseResult(case.case_id, case.expected, actual, actual is case.expected)
                else:
                    result = CaseResult(case.case_id, case.expected, actual, False, "non_boolean_result")
        results.append(result)
        if event_sink is not None:
            emit_event(
                event_sink, "public.case_passed" if result.passed else "public.case_failed", evaluate_cases,
                child_id=child.child_id, case_id=result.case_id,
                expected=result.expected, actual=result.actual, error=result.error,
            )
    evaluation = EvaluationResult(child.child_id, child.lineage_sha256, tuple(results))
    if event_sink is not None:
        status = "passed" if evaluation.passed else "failed"
        emit_event(
            event_sink, f"public.suite.{status}", evaluate_cases, child_id=child.child_id,
            passed_count=evaluation.passed_count, total=evaluation.total, status=status,
            reason=None if evaluation.passed else "public evaluation failed",
        )
    return evaluation
