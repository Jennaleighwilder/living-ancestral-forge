from __future__ import annotations

import random
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from collections.abc import Iterable, Mapping

from .contracts import CandidateChild, ChildStatus, canonical_sha256
from .evaluation import EvaluationResult, evaluate_cases
from .events import ForgeEventSink, HashChainEventRecorder, NullEventSink
from .observation import RunEventStream, TrialEventSink, emit_event
from .hidden_gate import HiddenVerification, HiddenVerifier, verify_with_observation
from .library import LearningLibrary
from .operators import MutationFamily, ThresholdTask
from .receipts import ReceiptChainError, ReceiptLedger
from .rollback import RollbackGuard


class RankingStrategy(str, Enum):
    FIXED = "fixed"
    RANDOM = "random"
    LINEAGE = "lineage"


_FIXED_ORDER = {
    family.value: index
    for index, family in enumerate(
        (
            MutationFamily.HIGH_THRESHOLD_ONLY,
            MutationFamily.LOW_THRESHOLD_ONLY,
            MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION,
            MutationFamily.INVERTED_STATE_RETENTION,
            MutationFamily.ALWAYS_RETAIN,
        )
    )
}


@dataclass(frozen=True)
class TrialResult:
    child: CandidateChild
    public: EvaluationResult
    hidden: HiddenVerification | None
    before_hash: str
    after_hash: str
    receipt_hash: str


@dataclass(frozen=True)
class SearchResult:
    strategy: RankingStrategy
    trials: tuple[TrialResult, ...]
    winner: CandidateChild | None


def rank_children(
    children: Iterable[CandidateChild],
    strategy: RankingStrategy,
    *,
    priors: Mapping[str, int] | None = None,
    seed: int = 0,
) -> tuple[CandidateChild, ...]:
    ranked = list(children)
    if strategy is RankingStrategy.FIXED:
        ranked.sort(key=lambda child: (_FIXED_ORDER.get(child.mutation_family, 999), child.child_id))
    elif strategy is RankingStrategy.RANDOM:
        random.Random(seed).shuffle(ranked)
    elif strategy is RankingStrategy.LINEAGE:
        weights = priors or {}
        ranked.sort(
            key=lambda child: (
                -int(weights.get(child.mutation_family, 1)),
                child.mutation_family,
                child.child_id,
            )
        )
    else:
        raise ValueError(f"unknown ranking strategy: {strategy}")
    return tuple(ranked)


def _evaluation_payload(result: EvaluationResult) -> dict[str, object]:
    return {
        "passed": result.passed,
        "passed_count": result.passed_count,
        "total": result.total,
        "cases": [
            {
                "case_id": case.case_id,
                "expected": case.expected,
                "actual": case.actual,
                "passed": case.passed,
                "error": case.error,
            }
            for case in result.cases
        ],
    }


def run_search(
    *,
    task: ThresholdTask,
    children: Iterable[CandidateChild],
    strategy: RankingStrategy,
    seed: int,
    priors: Mapping[str, int],
    hidden_verifier: HiddenVerifier,
    library: LearningLibrary,
    receipt_ledger: ReceiptLedger,
    workspace: Path,
    event_sink: ForgeEventSink | None = None,
    heldout_commitment_sha256: str | None = None,
) -> SearchResult:
    chain = receipt_ledger.verify()
    if not chain.valid:
        raise ReceiptChainError(chain.error or "receipt chain is invalid")
    if hidden_verifier.total_accesses != 0:
        raise ValueError("selection requires a fresh hidden verifier with zero prior accesses")

    if type(event_sink) is NullEventSink:
        event_sink = None
    elif isinstance(event_sink, HashChainEventRecorder):
        event_sink = RunEventStream.resume(event_sink)
    if event_sink is not None and heldout_commitment_sha256 is None:
        heldout_commitment_sha256 = hidden_verifier.study_commitment(seed)
    ranked = rank_children(children, strategy, priors=priors, seed=seed)
    if event_sink is not None:
        emit_event(
            event_sink, "children.ranked", rank_children, refs=(f"task:{task.task_id}",),
            task_id=task.task_id, strategy=strategy.value, seed=seed,
            child_ids=[child.child_id for child in ranked], verified_priors=dict(priors),
        )
    trials: list[TrialResult] = []
    winner: CandidateChild | None = None

    for child in ranked:
        hidden: HiddenVerification | None = None
        trial_sink = None
        if event_sink is not None:
            attempt_id = canonical_sha256({
                "task_id": task.task_id, "strategy": strategy.value, "seed": seed, "child_id": child.child_id,
            })
            trial_sink = TrialEventSink(event_sink, attempt_id, child.child_id)
        guard = RollbackGuard(workspace, event_sink=trial_sink)
        with guard:
            (Path(workspace) / "candidate.py").write_text(child.source_code, encoding="utf-8")
            public = evaluate_cases(child, task.public_cases, event_sink=trial_sink)
            if not public.passed:
                terminal = child.transition(ChildStatus.SCAR, reason="public evaluation failed")
            else:
                if trial_sink is None:
                    hidden = hidden_verifier.verify(child)
                else:
                    hidden = verify_with_observation(
                        hidden_verifier, child, event_sink=trial_sink, fixture_pack_id=task.task_id,
                        heldout_commitment_sha256=heldout_commitment_sha256,
                    )
                if hidden.passed:
                    terminal = child.transition(ChildStatus.GOLD, reason="one-shot hidden verification passed")
                else:
                    terminal = child.transition(ChildStatus.SCAR, reason="one-shot hidden verification failed")

        trial_evidence = {
            "schema": "ancestral_program_forge_trial/v1",
            "task_id": task.task_id,
            "strategy": strategy.value,
            "seed": seed,
            "child_id": terminal.child_id,
            "lineage_sha256": terminal.lineage_sha256,
            "void_blessing": terminal.void_blessing,
            "parent_ids": list(terminal.parent_ids),
            "problem_family": terminal.problem_family,
            "mutation_family": terminal.mutation_family,
            "source_sha256": terminal.source_sha256,
            "status": terminal.status.value,
            "terminal_reason": terminal.terminal_reason,
            "selection_hidden_accesses": 0,
            "hidden_access_count": 0 if hidden is None else hidden.access_count,
            "public": _evaluation_payload(public),
            "hidden": None if hidden is None else _evaluation_payload(hidden.evaluation),
            "rollback": {
                "before_sha256": guard.before_hash,
                "after_sha256": guard.after_hash,
                "restored": guard.restored,
            },
        }
        trial_id = canonical_sha256(trial_evidence)
        prepared = receipt_ledger.append(
            {
                **trial_evidence,
                "trial_id": trial_id,
                "admission_state": "PREPARED",
            }
        )
        if trial_sink is not None:
            emit_event(
                trial_sink, "admission.prepared", run_search,
                refs=(f"trial:{trial_id}", f"receipt:{prepared['entry_hash']}"),
                outcome_status=terminal.status.value, prepared_receipt_hash=prepared["entry_hash"],
            )
        try:
            library.record_outcome(
                terminal,
                hidden,
                public_evaluation=public,
                selection_hidden_accesses=0,
            )
        except Exception as exc:
            aborted = receipt_ledger.append(
                {
                    "schema": "ancestral_program_forge_admission/v1",
                    "trial_id": trial_id,
                    "child_id": terminal.child_id,
                    "lineage_sha256": terminal.lineage_sha256,
                    "status": terminal.status.value,
                    "admission_state": "ABORTED",
                    "prepared_receipt_hash": prepared["entry_hash"],
                    "error_type": type(exc).__name__,
                }
            )
            if trial_sink is not None:
                emit_event(
                    trial_sink, "admission.aborted", run_search,
                    refs=(f"trial:{trial_id}", f"receipt:{aborted['entry_hash']}"),
                    prepared_receipt_hash=prepared["entry_hash"], aborted_receipt_hash=aborted["entry_hash"],
                    error_code=type(exc).__name__,
                )
            raise
        committed = receipt_ledger.append(
            {
                "schema": "ancestral_program_forge_admission/v1",
                "trial_id": trial_id,
                "child_id": terminal.child_id,
                "lineage_sha256": terminal.lineage_sha256,
                "status": terminal.status.value,
                "admission_state": "COMMITTED",
                "prepared_receipt_hash": prepared["entry_hash"],
            }
        )
        if trial_sink is not None:
            emit_event(
                trial_sink, "admission.committed", run_search,
                refs=(f"trial:{trial_id}", f"receipt:{committed['entry_hash']}"),
                outcome_status=terminal.status.value, receipt_hash=committed["entry_hash"],
                terminal_reason=terminal.terminal_reason,
            )
        trial = TrialResult(
            child=terminal,
            public=public,
            hidden=hidden,
            before_hash=str(guard.before_hash),
            after_hash=str(guard.after_hash),
            receipt_hash=str(committed["entry_hash"]),
        )
        trials.append(trial)
        if terminal.status is ChildStatus.GOLD:
            winner = terminal
            if event_sink is not None:
                library.observe_committed_lineage(terminal, committed["entry_hash"], event_sink=event_sink)
            break

    return SearchResult(strategy=strategy, trials=tuple(trials), winner=winner)
