from __future__ import annotations

import hashlib
import json
import tempfile
from dataclasses import asdict, dataclass
from pathlib import Path
from types import MappingProxyType

from .contracts import CandidateChild, canonical_sha256
from .evaluation import EvaluationCase
from .events import ForgeEventSink, NullEventSink
from .heldout import HeldOutCommitmentV1, commit_heldout, disclose_heldout, study_salt
from .hidden_gate import HiddenVerifier
from .library import LearningLibrary
from .operators import MutationFamily, ThresholdTask, breed_children
from .observation import RunEventStream, emit_event, staged_output
from .receipts import ReceiptLedger
from .trial import RankingStrategy, SearchResult, run_search
from .run_contracts import FeedRequestV1, RunEnvelopeV1


_ARTIFACT_NAMES = (
    "experiment-report.json",
    "receipts.jsonl",
    "training-library.sqlite3",
    "fixed-library.sqlite3",
    "random-library.sqlite3",
    "lineage-library.sqlite3",
)


@dataclass(frozen=True)
class ExperimentVerification:
    manifest_valid: bool
    receipt_chain_valid: bool
    errors: tuple[str, ...]


def _fixtures() -> tuple[
    ThresholdTask,
    tuple[EvaluationCase, ...],
    ThresholdTask,
    tuple[EvaluationCase, ...],
]:
    problem_family = "two_threshold_boolean_state_retention"
    training_public = (
        EvaluationCase("train-high-activates", False, 80.0, 20.0, 80.0, True),
        EvaluationCase("train-low-deactivates", True, 20.0, 20.0, 80.0, False),
    )
    training_hidden = (
        EvaluationCase("train-middle-true", True, 50.0, 20.0, 80.0, True),
        EvaluationCase("train-middle-false", False, 50.0, 20.0, 80.0, False),
        EvaluationCase("train-upper-equality", False, 80.0, 20.0, 80.0, True),
        EvaluationCase("train-lower-equality", True, 20.0, 20.0, 80.0, False),
    )
    held_public = (
        EvaluationCase("held-high-activates", False, 90.0, 10.0, 90.0, True),
        EvaluationCase("held-low-deactivates", True, 10.0, 10.0, 90.0, False),
    )
    held_hidden = (
        EvaluationCase("held-middle-true", True, 55.0, 10.0, 90.0, True),
        EvaluationCase("held-middle-false", False, 55.0, 10.0, 90.0, False),
        EvaluationCase("held-upper-equality", False, 90.0, 10.0, 90.0, True),
        EvaluationCase("held-lower-equality", True, 10.0, 10.0, 90.0, False),
    )
    return (
        ThresholdTask(
            "training-controller-20-80",
            problem_family,
            20.0,
            80.0,
            training_public,
        ),
        training_hidden,
        ThresholdTask(
            "held-out-controller-10-90",
            problem_family,
            10.0,
            90.0,
            held_public,
        ),
        held_hidden,
    )


def _candidate_set_sha256(children) -> str:
    return canonical_sha256(
        [
            {
                "lineage_sha256": child.lineage_sha256,
                "mutation_family": child.mutation_family,
                "source_sha256": child.source_sha256,
            }
            for child in sorted(children, key=lambda item: item.mutation_family)
        ]
    )


def _case_set_sha256(cases: tuple[EvaluationCase, ...]) -> str:
    return canonical_sha256([asdict(case) for case in cases])


def _summary(
    result: SearchResult,
    *,
    candidate_set_sha256: str,
    hidden_case_set_sha256: str,
) -> dict[str, object]:
    return {
        "strategy": result.strategy.value,
        "candidate_set_sha256": candidate_set_sha256,
        "hidden_case_set_sha256": hidden_case_set_sha256,
        "trial_count": len(result.trials),
        "winner_family": None if result.winner is None else result.winner.mutation_family,
        "winner_status": None if result.winner is None else result.winner.status.value,
        "trials": [
            {
                "child_id": trial.child.child_id,
                "lineage_sha256": trial.child.lineage_sha256,
                "mutation_family": trial.child.mutation_family,
                "status": trial.child.status.value,
                "public_passed": trial.public.passed,
                "hidden_access_count": 0 if trial.hidden is None else trial.hidden.access_count,
                "hidden_passed": None if trial.hidden is None else trial.hidden.passed,
                "rollback_restored": trial.before_hash == trial.after_hash,
                "receipt_hash": trial.receipt_hash,
            }
            for trial in result.trials
        ],
    }


def _sha_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class ExperimentObservation:
    """Fixture custody stays here. Only the event stream enters the search."""
    def __init__(self, envelope: RunEnvelopeV1, sink: ForgeEventSink, *, manifest_ref: str) -> None:
        self.envelope = envelope
        self.manifest_ref = manifest_ref
        self.stream = RunEventStream.open(envelope, sink)
        seed = envelope.request.seed
        self._salt = study_salt(seed)
        self._packs: dict[str, tuple[EvaluationCase, ...]] = {}
        self.commitments: dict[str, HeldOutCommitmentV1] = {}

    def bind(self, pack_id: str, cases: tuple[EvaluationCase, ...]) -> str:
        self._packs[pack_id] = cases
        commitment = commit_heldout(cases, self._salt)
        self.commitments[pack_id] = commitment
        return commitment.commitment_sha256

    def disclosure(self) -> dict:
        return {
            pack_id: disclose_heldout(self.commitments[pack_id], cases, self._salt)
            for pack_id, cases in self._packs.items()
        }


def run_controlled_experiment(
    output_dir: Path, seed: int = 33, *, event_sink: ForgeEventSink | None = None,
    narrative_focus: str = "lineage",
) -> dict[str, object]:
    if event_sink is None or type(event_sink) is NullEventSink:
        return _run_controlled_experiment(output_dir, seed, None)
    observation = ExperimentObservation(
        RunEnvelopeV1(FeedRequestV1(seed, narrative_focus)), event_sink, manifest_ref="manifest.json",
    )
    with staged_output(output_dir) as stage:
        return _run_controlled_experiment(stage, seed, observation)


def _prepare_children(
    task: ThresholdTask, parents: tuple[str, ...], event_sink: ForgeEventSink | None,
    commitment: str | None,
) -> tuple[CandidateChild, ...]:
    if event_sink is not None:
        refs = (f"task:{task.task_id}",)
        emit_event(
            event_sink, "task.declared", _prepare_children, refs=refs,
            task_id=task.task_id, problem_family=task.problem_family, candidate_budget=len(MutationFamily),
            stop_rule="Stop at the first COMMITTED GOLD outcome or after all five candidates.",
            public_case_set_sha256=_case_set_sha256(task.public_cases),
            fixture_pack_id=task.task_id, heldout_commitment_sha256=commitment,
        )
        emit_event(event_sink, "parents.loaded", _prepare_children, refs=refs,
                   task_id=task.task_id, parent_ids=list(parents))
    return breed_children(task, parents, event_sink=event_sink)


def _private_workspace(path: Path, parent_bytes: bytes) -> Path:
    """The V1 fixture includes modes. Its enclosing temporary directory is private."""
    path.mkdir()
    path.chmod(0o755)
    parent = path / "parent-state.bin"
    parent.write_bytes(parent_bytes)
    parent.chmod(0o644)
    return path


def _run_controlled_experiment(
    output_dir: Path, seed: int, observation: ExperimentObservation | None,
) -> dict[str, object]:
    output_dir = Path(output_dir)
    if output_dir.exists() and any(output_dir.iterdir()):
        raise FileExistsError(f"experiment output must be empty: {output_dir}")
    output_dir.mkdir(parents=True, exist_ok=True)

    training_task, training_hidden, held_task, held_hidden = _fixtures()
    event_sink = None if observation is None else observation.stream
    training_commitment = None
    held_commitment = None
    if observation is not None:
        training_commitment = observation.bind(training_task.task_id, training_hidden)
        held_commitment = observation.bind(held_task.task_id, held_hidden)
        request = observation.envelope.request
        emit_event(
            event_sink, "run.opened", _run_controlled_experiment, refs=(observation.envelope.run_id,),
            seed=seed, narrative_focus=request.narrative_focus,
            request_sha256=observation.envelope.run_id.removeprefix("sha256:"),
            environment_id=training_task.problem_family, fixture_pack_id=held_task.task_id,
            heldout_commitment_sha256=held_commitment,
        )
    training_stream = event_sink.fork() if event_sink is not None else None
    held_stream = event_sink.fork() if event_sink is not None else None
    training_children = _prepare_children(
        training_task,
        ("training-threshold-parent", "training-memory-parent"), training_stream, training_commitment,
    )
    held_children = _prepare_children(
        held_task,
        ("held-out-threshold-parent", "held-out-memory-parent"), held_stream, held_commitment,
    )
    training_candidate_hash = _candidate_set_sha256(training_children)
    held_candidate_hash = _candidate_set_sha256(held_children)
    training_hidden_hash = _case_set_sha256(training_hidden)
    held_hidden_hash = _case_set_sha256(held_hidden)
    receipt_ledger = ReceiptLedger(output_dir / "receipts.jsonl")

    with tempfile.TemporaryDirectory(prefix="forge-trials-", dir=output_dir) as trial_tmp:
        trial_root = Path(trial_tmp)

        training_workspace = _private_workspace(trial_root / "training", b"training-parent\x00")
        with LearningLibrary(output_dir / "training-library.sqlite3") as training_library:
            training_result = run_search(
                task=training_task,
                children=training_children,
                strategy=RankingStrategy.FIXED,
                seed=seed,
                priors={},
                hidden_verifier=HiddenVerifier(training_hidden),
                library=training_library,
                receipt_ledger=receipt_ledger,
                workspace=training_workspace,
                event_sink=training_stream, heldout_commitment_sha256=training_commitment,
            )
            verified_priors = MappingProxyType(training_library.family_priors(training_task.problem_family))

        control_results: dict[str, dict[str, object]] = {}
        for strategy in (
            RankingStrategy.FIXED,
            RankingStrategy.RANDOM,
            RankingStrategy.LINEAGE,
        ):
            workspace = _private_workspace(trial_root / strategy.value, b"held-out-parent\x00")
            arm_stream = None
            if held_stream is not None:
                provenance = training_stream if strategy is RankingStrategy.LINEAGE else held_stream
                arm_stream = provenance.fork()
            library_path = output_dir / f"{strategy.value}-library.sqlite3"
            with LearningLibrary(library_path) as library:
                result = run_search(
                    task=held_task,
                    children=held_children,
                    strategy=strategy,
                    seed=seed,
                    priors=verified_priors if strategy is RankingStrategy.LINEAGE else {},
                    hidden_verifier=HiddenVerifier(held_hidden),
                    library=library,
                    receipt_ledger=receipt_ledger,
                    workspace=workspace,
                    event_sink=arm_stream, heldout_commitment_sha256=held_commitment,
                )
            control_results[strategy.value] = _summary(
                result,
                candidate_set_sha256=held_candidate_hash,
                hidden_case_set_sha256=held_hidden_hash,
            )

    chain = receipt_ledger.verify()
    training_summary = _summary(
        training_result,
        candidate_set_sha256=training_candidate_hash,
        hidden_case_set_sha256=training_hidden_hash,
    )
    training_summary.update(
        {
            "task_id": training_task.task_id,
            "low": training_task.low,
            "high": training_task.high,
            "public_case_labels": [case.case_id for case in training_task.public_cases],
        }
    )
    report: dict[str, object] = {
        "schema": "ancestral_program_forge_experiment/v1",
        "seed": seed,
        "problem_family": training_task.problem_family,
        "training": training_summary,
        "held_out": {
            "task_id": held_task.task_id,
            "low": held_task.low,
            "high": held_task.high,
            "public_case_labels": [case.case_id for case in held_task.public_cases],
            "candidate_set_sha256": held_candidate_hash,
            "hidden_case_set_sha256": held_hidden_hash,
        },
        "verified_training_priors": dict(verified_priors),
        "controls": control_results,
        "comparison": {
            "fixed_trials": control_results["fixed"]["trial_count"],
            "random_trials": control_results["random"]["trial_count"],
            "lineage_trials": control_results["lineage"]["trial_count"],
            "lineage_beats_fixed": (
                int(control_results["lineage"]["trial_count"])
                < int(control_results["fixed"]["trial_count"])
            ),
            "verified_prior_for_winner": verified_priors[
                MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value
            ],
        },
        "receipt_chain": {
            "valid": chain.valid,
            "entries": chain.entries,
            "head_hash": chain.head_hash,
        },
    }
    report_path = output_dir / "experiment-report.json"
    report_path.write_text(
        json.dumps(report, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    manifest = {
        "schema": "ancestral_program_forge_manifest/v1",
        "files": {
            name: _sha_file(output_dir / name)
            for name in _ARTIFACT_NAMES
        },
    }
    manifest_path = output_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    if event_sink is not None:
        emit_event(
            arm_stream, "manifest.sealed", _run_controlled_experiment,
            refs=(observation.manifest_ref, f"receipt:{chain.head_hash}"),
            manifest_sha256=_sha_file(manifest_path), receipt_chain_head=chain.head_hash,
        )
    return report


def verify_experiment(output_dir: Path) -> ExperimentVerification:
    output_dir = Path(output_dir)
    errors: list[str] = []

    def add_error(name: str) -> None:
        if name not in errors:
            errors.append(name)

    manifest_valid = True
    files: dict[str, object] = {}
    try:
        manifest = json.loads((output_dir / "manifest.json").read_text(encoding="utf-8"))
        if not isinstance(manifest, dict):
            raise TypeError("manifest must be an object")
        if set(manifest) != {"schema", "files"}:
            raise ValueError("manifest fields do not match V1")
        if manifest.get("schema") != "ancestral_program_forge_manifest/v1":
            raise ValueError("manifest schema does not match V1")
        declared_files = manifest.get("files")
        if not isinstance(declared_files, dict):
            raise TypeError("manifest files must be an object")
        files = declared_files
        if set(files) != set(_ARTIFACT_NAMES):
            raise ValueError("manifest inventory does not match V1")
        if any(
            not isinstance(value, str)
            or len(value) != 64
            or any(character not in "0123456789abcdef" for character in value)
            for value in files.values()
        ):
            raise ValueError("manifest contains an invalid SHA-256")
    except Exception:
        manifest_valid = False
        add_error("manifest.json")

    for relative in _ARTIFACT_NAMES:
        expected_hash = files.get(relative)
        path = output_dir / relative
        if (
            not isinstance(expected_hash, str)
            or not path.is_file()
            or _sha_file(path) != expected_hash
        ):
            manifest_valid = False
            add_error(relative)

    receipt_path = output_dir / "receipts.jsonl"
    receipt_bound = (
        receipt_path.is_file()
        and isinstance(files.get("receipts.jsonl"), str)
        and _sha_file(receipt_path) == files["receipts.jsonl"]
    )
    chain = ReceiptLedger(receipt_path).verify()
    receipt_chain_valid = receipt_bound and chain.valid and chain.entries > 0

    report_path = output_dir / "experiment-report.json"
    if report_path.is_file():
        try:
            report = json.loads(report_path.read_text(encoding="utf-8"))
            declared_chain = report["receipt_chain"]
            if (
                declared_chain.get("valid") is not True
                or declared_chain.get("entries") != chain.entries
                or declared_chain.get("head_hash") != chain.head_hash
            ):
                receipt_chain_valid = False
                add_error("experiment-report.json")
            reported_receipts = [
                trial["receipt_hash"] for trial in report["training"]["trials"]
            ]
            for strategy in ("fixed", "random", "lineage"):
                reported_receipts.extend(
                    trial["receipt_hash"]
                    for trial in report["controls"][strategy]["trials"]
                )
            admission = ReceiptLedger(receipt_path).verify_completed_admissions(
                reported_receipts
            )
            if not admission.valid:
                receipt_chain_valid = False
                add_error("receipts.jsonl")
        except Exception:
            receipt_chain_valid = False
            add_error("experiment-report.json")
    else:
        receipt_chain_valid = False

    if not receipt_chain_valid:
        add_error("receipts.jsonl")
    return ExperimentVerification(
        manifest_valid=manifest_valid,
        receipt_chain_valid=receipt_chain_valid,
        errors=tuple(errors),
    )

