from __future__ import annotations

from dataclasses import dataclass
from inspect import signature
from typing import Iterable

from .contracts import CandidateChild
from .events import ForgeEventSink
from .observation import emit_event
from .evaluation import EvaluationCase, EvaluationResult, evaluate_cases
from .heldout import commit_heldout, study_salt


class HiddenAccessError(RuntimeError):
    pass


@dataclass(frozen=True)
class HiddenVerification:
    child_id: str
    lineage_sha256: str
    access_count: int
    evaluation: EvaluationResult

    @property
    def passed(self) -> bool:
        return self.evaluation.passed


def _access_payload(
    child_id: str, access_count: int, fixture_pack_id: str | None, commitment: str | None,
) -> dict[str, str | int]:
    access = {"child_id": child_id, "access_count": access_count}
    if fixture_pack_id is not None and commitment is not None:
        access.update(fixture_pack_id=fixture_pack_id, heldout_commitment_sha256=commitment)
    return access


def _emit_suite(
    sink: ForgeEventSink, source: object, result: HiddenVerification, access: dict[str, str | int],
) -> None:
    status = "passed" if result.passed else "failed"
    emit_event(
        sink, f"hidden.suite.{status}", source, **access,
        passed_count=result.evaluation.passed_count, total=result.evaluation.total, status=status,
        reason=None if result.passed else "one-shot hidden verification failed",
    )


class HiddenVerifier:
    def __init__(self, cases: Iterable[EvaluationCase]) -> None:
        self._cases = tuple(cases)
        self._accesses: dict[str, int] = {}

    def study_commitment(self, seed: int) -> str:
        return commit_heldout(self._cases, study_salt(seed)).commitment_sha256

    @property
    def total_accesses(self) -> int:
        return sum(self._accesses.values())

    def access_count(self, child: CandidateChild) -> int:
        return self._accesses.get(child.lineage_sha256, 0)

    def verify(
        self, child: CandidateChild, *, event_sink: ForgeEventSink | None = None,
        fixture_pack_id: str | None = None, heldout_commitment_sha256: str | None = None,
    ) -> HiddenVerification:
        if self.access_count(child) != 0:
            raise HiddenAccessError(f"hidden access already consumed for {child.child_id}")
        self._accesses[child.lineage_sha256] = 1
        if event_sink is not None:
            access = _access_payload(
                child.child_id, self.access_count(child), fixture_pack_id, heldout_commitment_sha256,
            )
            emit_event(event_sink, "hidden.access_consumed", HiddenVerifier.verify, **access)
        # Hidden evaluation deliberately uses the private, unobserved case loop.
        evaluation = evaluate_cases(child, self._cases)
        result = HiddenVerification(
            child_id=child.child_id,
            lineage_sha256=child.lineage_sha256,
            access_count=1,
            evaluation=evaluation,
        )
        if event_sink is not None:
            _emit_suite(event_sink, HiddenVerifier.verify, result, access)
        return result


def verify_with_observation(
    verifier: HiddenVerifier, child: CandidateChild, *, event_sink: ForgeEventSink,
    fixture_pack_id: str, heldout_commitment_sha256: str | None,
) -> HiddenVerification:
    verify = verifier.verify
    options = {
        "event_sink": event_sink,
        "fixture_pack_id": fixture_pack_id,
        "heldout_commitment_sha256": heldout_commitment_sha256,
    }
    try:
        signature(verify, follow_wrapped=False).bind(child, **options)
    except (TypeError, ValueError):
        # Legacy or uninspectable callables use the original child-only signature.
        pass
    else:
        return verify(child, **options)

    # The legacy override owns its counter. Its return supplies the first
    # evidence this adapter can observe about access and evaluation.
    result = verify(child)
    access = _access_payload(result.child_id, result.access_count, fixture_pack_id, heldout_commitment_sha256)
    if result.access_count > 0:
        emit_event(event_sink, "hidden.access_consumed", verify_with_observation, **access)
    _emit_suite(event_sink, verify_with_observation, result, access)
    return result
