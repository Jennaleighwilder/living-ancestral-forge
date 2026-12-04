"""Deterministic event-only reducer for the four V1 search arms."""
from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from copy import deepcopy
from dataclasses import asdict, dataclass, field
from types import MappingProxyType

from .contracts import canonical_sha256
from .evaluation import CaseResult, EvaluationCase
from .event_payload import check_evidence_refs
from .events import DomainEventV1, ForgeEventType, _hashes, verify_event_chain
from .operators import MutationFamily
from .run_contracts import FeedRequestV1, RunEnvelopeV1, canonical_json_bytes
from .source_refs import SourceRefV1
from .trial import RankingStrategy, rank_children


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def match(actual, expected, name: str) -> None:
    """JSON-typed equality also distinguishes booleans, integers, and floats."""
    require(canonical_json_bytes(actual) == canonical_json_bytes(expected), name)


_SEMANTIC_SEAL_SCHEMA = "ancestral_program_forge_semantic_seal/v1"
_SEMANTIC_SEAL_FIELDS = frozenset({
    "schema", "run_id", "seq", "event_type", "caused_by", "source_ref",
    "evidence_refs", "payload", "event_id", "prev_hash", "event_hash",
})
_CHAIN_FIELDS = frozenset({"event_id", "prev_hash", "event_hash"})
_DIGEST = re.compile(r"[0-9a-f]{64}")


def semantic_seal(row: dict) -> dict:
    """Project a physical manifest seal into its separately typed semantic identity."""
    body = deepcopy({
        k: v for k, v in row.items() if k not in ("prev_hash", "event_id", "event_hash")
    })
    body["schema"] = _SEMANTIC_SEAL_SCHEMA
    body["event_type"] = ForgeEventType.MANIFEST_SEALED.value
    body["payload"] = {"receipt_chain_head": row["payload"]["receipt_chain_head"]}
    event_id, head = _hashes(body, row["prev_hash"])
    return dict(body, prev_hash=row["prev_hash"], event_id=event_id, event_hash=head)


def verify_semantic_seal(prefix: Iterable[DomainEventV1 | dict], seal: dict) -> bool:
    """Verify a storage-independent seal linked to a valid raw V1 event prefix."""
    rows = [asdict(row) if isinstance(row, DomainEventV1) else row for row in prefix]
    try:
        if not verify_event_chain(rows) or not isinstance(seal, dict) or seal.keys() != _SEMANTIC_SEAL_FIELDS:
            return False
        if any(row["event_type"] == ForgeEventType.MANIFEST_SEALED.value for row in rows):
            return False
        if seal["schema"] != _SEMANTIC_SEAL_SCHEMA:
            return False
        if seal["run_id"] != rows[0]["run_id"] or seal["seq"] != len(rows) or type(seal["seq"]) is not int:
            return False
        if seal["event_type"] != ForgeEventType.MANIFEST_SEALED.value:
            return False
        if seal["caused_by"] != rows[-1]["event_id"]:
            return False
        SourceRefV1(**seal["source_ref"])
        if not isinstance(seal["evidence_refs"], list):
            return False
        check_evidence_refs(seal["evidence_refs"])
        payload = seal["payload"]
        if (not isinstance(payload, dict) or payload.keys() != {"receipt_chain_head"}
                or not isinstance(payload["receipt_chain_head"], str)
                or not _DIGEST.fullmatch(payload["receipt_chain_head"])):
            return False
        committed = next(
            (row for row in reversed(rows)
             if row["event_type"] == ForgeEventType.ADMISSION_COMMITTED.value),
            None,
        )
        if committed is None:
            return False
        receipt_head = committed["payload"]["receipt_hash"]
        receipt_ref = f"receipt:{receipt_head}"
        if (payload["receipt_chain_head"] != receipt_head
                or receipt_ref not in committed["evidence_refs"]
                or seal["evidence_refs"] != ["v1/manifest.json", receipt_ref]):
            return False
        if seal["prev_hash"] != rows[-1]["event_hash"]:
            return False
        body = {key: value for key, value in seal.items() if key not in _CHAIN_FIELDS}
        event_id, event_hash = _hashes(body, seal["prev_hash"])
        return (seal["event_id"] == event_id and seal["event_hash"] == event_hash
                and event_id not in {row["event_id"] for row in rows})
    except (KeyError, TypeError, ValueError, RecursionError):
        return False


@dataclass(frozen=True, slots=True)
class ReplayChild:
    child_id: str
    mutation_family: str
    parent_ids: tuple[str, ...]
    lineage_sha256: str
    source_sha256: str
    void_blessing: str


@dataclass(frozen=True, slots=True)
class ReplayTask:
    task_id: str
    problem_family: str
    public_case_set_sha256: str
    heldout_commitment_sha256: str
    children: tuple[ReplayChild, ...]


@dataclass(frozen=True, slots=True)
class ReplayRanking:
    arm: str
    task_id: str
    strategy: str
    child_ids: tuple[str, ...]
    verified_priors: Mapping[str, int]


class _PriorSnapshot(Mapping):
    """Read-only prior map. Dataclass wire exports receive an independent JSON object."""
    __slots__ = ("_values",)

    def __init__(self, values):
        object.__setattr__(self, "_values", MappingProxyType(dict(values)))

    def __setattr__(self, name, value):
        raise AttributeError("replay priors are immutable")

    def __getitem__(self, key):
        return self._values[key]

    def __iter__(self):
        return iter(self._values)

    def __len__(self):
        return len(self._values)

    def __deepcopy__(self, memo):
        return dict(self._values)


@dataclass(frozen=True, slots=True)
class ReplayTrial:
    arm: str
    task_id: str
    attempt_id: str
    trial_id: str
    child_id: str
    public_fixtures: tuple[EvaluationCase, ...]
    public_cases: tuple[CaseResult, ...]
    public_passed: bool
    hidden_passed: bool | None
    hidden_passed_count: int
    hidden_total: int
    before_sha256: str
    status: str
    terminal_reason: str
    prepared_receipt_hash: str
    receipt_hash: str
    edge_hash: str | None


@dataclass(frozen=True, slots=True)
class ReplayStateV1:
    schema: str
    run_id: str
    request: FeedRequestV1
    tasks: tuple[ReplayTask, ...]
    rankings: tuple[ReplayRanking, ...]
    trials: tuple[ReplayTrial, ...]
    event_count: int
    event_chain_head: str
    receipt_chain_head: str
    checksum: str = field(init=False, default="")

    def __post_init__(self):
        body = asdict(self)
        del body["checksum"]
        object.__setattr__(self, "checksum", canonical_sha256(body))


class _Cursor:
    def __init__(self, rows):
        self.rows = rows
        self.index = 0

    @property
    def next_kind(self):
        return self.rows[self.index]["event_type"] if self.index < len(self.rows) else None

    @property
    def head(self):
        return self.rows[self.index - 1]["event_id"] if self.index else None

    def take(self, kind, *, refs=None, extra_fields=(), cause=None, **expected):
        require(self.next_kind == kind, f"event {self.index}: expected {kind}, got {self.next_kind}")
        row = self.rows[self.index]
        require(row["caused_by"] == (self.head if cause is None else cause), f"{kind}: wrong domain cause")
        self.index += 1
        payload = row["payload"]
        require(payload.keys() == expected.keys() | set(extra_fields), f"{kind}: payload fields")
        match({k: payload[k] for k in expected}, expected, f"{kind}: payload evidence")
        if refs is not None:
            match(row["evidence_refs"], refs, f"{kind}: evidence refs")
        return row


def _task(cursor, environment, opened_id):
    declaration = cursor.take("task.declared", problem_family=environment, candidate_budget=len(MutationFamily),
        stop_rule="Stop at the first COMMITTED GOLD outcome or after all five candidates.",
        extra_fields=("task_id", "public_case_set_sha256", "fixture_pack_id", "heldout_commitment_sha256"),
        cause=opened_id)
    declared = declaration["payload"]
    task = declared["task_id"]
    refs = [f"task:{task}"]
    require(declared["fixture_pack_id"] == task and declaration["evidence_refs"] == refs, "task declaration refs")
    parents = cursor.take("parents.loaded", task_id=task, extra_fields=("parent_ids",), refs=refs)["payload"]["parent_ids"]
    require(parents and len(parents) == len(set(parents)), "parents must be unique")
    parents_event = cursor.head
    children = []
    for family in MutationFamily:
        row = cursor.take("child.bred", task_id=task, parent_ids=parents, mutation_family=family.value,
                          void_blessing=canonical_sha256(parents), extra_fields=("child_id","lineage_sha256","source_sha256"),
                          cause=parents_event)
        payload = dict(row["payload"])
        child = payload["child_id"]
        require(child == "child-" + payload["lineage_sha256"][:16] and row["evidence_refs"] == [f"child:{child}"],
                "child identity or reference")
        del payload["task_id"]
        children.append(ReplayChild(**dict(payload, parent_ids=tuple(parents))))
    require(len({c.child_id for c in children}) == len(children), "duplicate child")
    return ReplayTask(task, environment, declared["public_case_set_sha256"],
                      declared["heldout_commitment_sha256"], tuple(children))


def _trial(cursor, arm, task, strategy, seed, child, committed_seq, previous_receipt):
    child_id = child.child_id
    attempt = canonical_sha256(dict(task_id=task.task_id, strategy=strategy, seed=seed, child_id=child_id))
    common = dict(trial_id=attempt, child_id=child_id)
    refs = [f"attempt:{attempt}"]
    snapshot = cursor.take("rollback.snapshot_captured", **common, refs=refs, extra_fields=("before_sha256",))
    before = snapshot["payload"]["before_sha256"]
    fixtures, results = [], []
    while cursor.next_kind == "public.case_started":
        start = cursor.take("public.case_started", **common, refs=refs, cause=snapshot["event_id"],
                            extra_fields=("case_id","inputs"))["payload"]
        kind = cursor.next_kind
        require(kind in ("public.case_passed", "public.case_failed"), "missing matching public result")
        result = cursor.take(kind, **common, refs=refs, case_id=start["case_id"],
                             extra_fields=("actual","error","expected"))["payload"]
        require(start["inputs"].keys() == {"state","signal","low","high"}, "public case inputs")
        passed = result["error"] is None and result["actual"] is result["expected"]
        require(passed == (kind == "public.case_passed"), "public case result contradicts verdict")
        fixtures.append(EvaluationCase(start["case_id"], **start["inputs"], expected=result["expected"]))
        results.append(CaseResult(start["case_id"], result["expected"], result["actual"], passed, result["error"]))
    require(results and len({r.case_id for r in results}) == len(results), "missing or duplicate public case")
    require(canonical_sha256([asdict(f) for f in fixtures]) == task.public_case_set_sha256, "public case set")
    public = all(r.passed for r in results)
    verdict = "passed" if public else "failed"
    reason = None if public else "public evaluation failed"
    cursor.take(f"public.suite.{verdict}", **common, refs=refs, total=len(results),
                passed_count=sum(r.passed for r in results), status=verdict, reason=reason)
    hidden = None
    hidden_count = hidden_total = 0
    if public:
        gate = dict(common, fixture_pack_id=task.task_id, heldout_commitment_sha256=task.heldout_commitment_sha256,
                    access_count=1)
        cursor.take("hidden.access_consumed", **gate, refs=refs)
        kind = cursor.next_kind
        require(kind in ("hidden.suite.passed", "hidden.suite.failed"), "missing matching one-shot hidden suite")
        hidden = kind == "hidden.suite.passed"
        reason = "one-shot hidden verification " + ("passed" if hidden else "failed")
        suite = cursor.take(kind, **gate, refs=refs, status="passed" if hidden else "failed",
                            reason=None if hidden else reason, extra_fields=("total","passed_count"))["payload"]
        hidden_count, hidden_total = suite["passed_count"], suite["total"]
        require(type(hidden_count) is int and type(hidden_total) is int and hidden_total > 0
                and 0 <= hidden_count <= hidden_total and hidden == (hidden_count == hidden_total), "hidden aggregate")
    cursor.take("rollback.restored", **common, refs=refs, restored=True, before_sha256=before, after_sha256=before)
    status = "GOLD" if hidden else "SCAR"
    prepared = cursor.take("admission.prepared", **common, outcome_status=status, extra_fields=("prepared_receipt_hash",))
    prepared_hash = prepared["payload"]["prepared_receipt_hash"]
    links = prepared["evidence_refs"]
    require(len(links) == 3 and re.fullmatch("trial:[0-9a-f]{64}", links[1])
            and links == [*refs, links[1], f"receipt:{prepared_hash}"], "PREPARED receipt refs")
    trial_id = links[1][6:]
    if not public:
        evidence = dict(
            schema="ancestral_program_forge_trial/v1", task_id=task.task_id, strategy=strategy, seed=seed,
            **asdict(child), problem_family=task.problem_family, status=status, terminal_reason=reason,
            selection_hidden_accesses=0, hidden_access_count=0, hidden=None,
            public=dict(passed=False, total=len(results), passed_count=sum(r.passed for r in results),
                        cases=[asdict(r) for r in results]),
            rollback=dict(before_sha256=before, after_sha256=before, restored=True),
        )
        require(trial_id == canonical_sha256(evidence), "public-failure PREPARED trial identity")
        prepared_payload = dict(evidence, trial_id=trial_id, admission_state="PREPARED")
        prepared_row = dict(seq=committed_seq - 1, prev_hash=previous_receipt, payload=prepared_payload)
        require(prepared_hash == canonical_sha256(prepared_row), "public-failure PREPARED receipt identity")
    committed = cursor.take("admission.committed", **common, outcome_status=status, terminal_reason=reason,
                            extra_fields=("receipt_hash",))
    receipt = committed["payload"]["receipt_hash"]
    match(committed["evidence_refs"], [*refs, links[1], f"receipt:{receipt}"], "COMMITTED receipt refs")
    admission = dict(schema="ancestral_program_forge_admission/v1", admission_state="COMMITTED",
                     child_id=child_id, lineage_sha256=child.lineage_sha256, status=status,
                     trial_id=trial_id, prepared_receipt_hash=prepared_hash)
    require(receipt == canonical_sha256(dict(seq=committed_seq, prev_hash=prepared_hash, payload=admission)),
            "COMMITTED receipt does not close the PREPARED entry")
    edge_hash = None
    if hidden:
        edge_refs = [f"receipt:{receipt}", f"lineage:{child.lineage_sha256}"]
        edge = cursor.take("lineage.edge_created", refs=edge_refs, child_id=child_id, parent_ids=child.parent_ids,
                           lineage_sha256=child.lineage_sha256, extra_fields=("edge_hash",))
        edge_hash = edge["payload"]["edge_hash"]
        edge_row = dict(child_id=child_id, lineage_sha256=child.lineage_sha256, problem_family=task.problem_family,
                        mutation_family=child.mutation_family, parent_ids_json=canonical_json_bytes(child.parent_ids).decode())
        require(edge_hash == canonical_sha256(edge_row), "lineage edge identity")
        cursor.take("prior.verified_updated", refs=edge_refs, mutation_family=child.mutation_family,
                    prior_before=1, prior_after=2, outcome_id=child_id)
    return ReplayTrial(arm, task.task_id, attempt, trial_id, child_id, tuple(fixtures), tuple(results), public,
                       hidden, hidden_count, hidden_total, before, status, reason, prepared_hash, receipt, edge_hash)


def _check_starting_workspaces(trials):
    starting_workspaces = {}
    for trial in trials:
        baseline = starting_workspaces.setdefault(trial.task_id, trial.before_sha256)
        require(trial.before_sha256 == baseline, "starting workspace differs between matched trials")


def replay_events(events: Iterable[DomainEventV1 | dict]) -> ReplayStateV1:
    rows = [asdict(e) if isinstance(e, DomainEventV1) else e for e in events]
    require(verify_event_chain(rows), "invalid event chain")
    cursor = _Cursor(rows)
    run_id = rows[0]["run_id"]
    opened = cursor.take("run.opened", refs=[run_id], request_sha256=run_id[7:],
                         extra_fields=("seed","narrative_focus","environment_id","fixture_pack_id","heldout_commitment_sha256"))["payload"]
    request = FeedRequestV1(opened["seed"], opened["narrative_focus"])
    require(run_id == RunEnvelopeV1(request).run_id, "run request identity")
    opened_id = cursor.head
    training = _task(cursor, opened["environment_id"], opened_id)
    training_batch = cursor.head
    held = _task(cursor, opened["environment_id"], opened_id)
    held_batch = cursor.head
    tasks = training, held
    require(training.task_id != held.task_id and held.task_id == opened["fixture_pack_id"]
            and held.heldout_commitment_sha256 == opened["heldout_commitment_sha256"], "task pack closure")
    child_ids = [c.child_id for t in tasks for c in t.children]
    require(len(child_ids) == len(set(child_ids)), "duplicate child across tasks")
    trials, rankings = [], []
    training_priors = {family.value: 1 for family in MutationFamily}
    training_prior_event = None
    for arm in ("training", "fixed", "random", "lineage"):
        strategy = "fixed" if arm == "training" else arm
        task = training if arm == "training" else held
        priors = training_priors if arm == "lineage" else {}
        ranked = rank_children(task.children, RankingStrategy(strategy), seed=request.seed, priors=priors)
        ids = tuple(c.child_id for c in ranked)
        provenance = training_batch if arm == "training" else held_batch
        if arm == "lineage":
            require(training_prior_event is not None, "missing training prior provenance")
            provenance = training_prior_event
        cursor.take("children.ranked", refs=[f"task:{task.task_id}"], task_id=task.task_id, strategy=strategy,
                    seed=request.seed, child_ids=ids, verified_priors=priors, cause=provenance)
        rankings.append(ReplayRanking(arm, task.task_id, strategy, ids, _PriorSnapshot(priors)))
        for child in ranked:
            previous_receipt = trials[-1].receipt_hash if trials else "0" * 64
            trial = _trial(cursor, arm, task, strategy, request.seed, child, 2 * len(trials) + 1, previous_receipt)
            trials.append(trial)
            if trial.status == "GOLD":
                if arm == "training":
                    training_priors[child.mutation_family] += 1
                    training_prior_event = cursor.head
                break
    _check_starting_workspaces(trials)
    for identities in ([t.trial_id for t in trials], [t.attempt_id for t in trials],
                       [h for t in trials for h in (t.prepared_receipt_hash, t.receipt_hash)]):
        require(len(set(identities)) == len(identities), "duplicate admission identity")
    receipt_head = trials[-1].receipt_hash
    cursor.take("manifest.sealed", refs=["v1/manifest.json", f"receipt:{receipt_head}"],
                receipt_chain_head=receipt_head, extra_fields=("manifest_sha256",))
    require(cursor.index == len(rows), "unexpected event after manifest.sealed")
    return ReplayStateV1("ancestral_program_forge_replay_state/v1", run_id, request, tasks, tuple(rankings),
                         tuple(trials), len(rows), semantic_seal(rows[-1])["event_hash"], receipt_head)
