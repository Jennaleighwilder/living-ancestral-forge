"""Compile the V1 run evidence and independently reconstruct its portable seal."""
from __future__ import annotations

import ast
import ctypes
import errno
import fcntl
import hashlib
import json
import os
import re
import secrets
import sqlite3
import stat
import sys
import tempfile
import zipfile
from contextlib import ExitStack, closing, suppress
from dataclasses import asdict, dataclass
from pathlib import Path
from types import CodeType

from .contracts import canonical_sha256
from .cues import CueMapV1
from .evaluation import evaluate_cases
from .experiment import _ARTIFACT_NAMES, _candidate_set_sha256, _fixtures, verify_experiment
from .heldout import commit_heldout, registered_study_bytes
from .library import _SCHEMA as LIBRARY_SCHEMA
from .operators import MutationFamily, breed_children
from .parity import _unique_object, compare_v1_reports
from .replay import match, replay_events, require, semantic_seal, verify_semantic_seal
from .run_contracts import canonical_json_bytes
from .source_inventory import SourceFileV1, SourceInventoryV1, _INDEX_PATH, _cached_index_span, verify_source_inventory
from .source_refs import REPOSITORY_ROOT
from .trace import _trace_lines, verify_trace
from .trace_reproduction import add_pulse, expected_capture, installed_revision
from .trial import _evaluation_payload


_COMPAT = "compat/experiment-report.v1.json"
_REPORT = "v1/experiment-report.json"
_EVENTS = "observation/events.jsonl"
_SOURCES = "observation/source-inventory.json"
_TRACE = "observation/trace.jsonl.gz"
_COMMITMENTS = "observation/heldout-commitments.json"
_DISCLOSURE = "observation/heldout-disclosure.json"
_INPUTS = {_COMPAT, _EVENTS, _SOURCES, _TRACE, _COMMITMENTS, _DISCLOSURE,
           "v1/manifest.json", *("v1/" + name for name in _ARTIFACT_NAMES)}
_DERIVED = {"cue-map.json", "claims.json", "canonical-payload.json", "replay-state.json"}
_MANIFEST = "run-bundle.json"
_REGISTRATION = "research/launch-study-v1.json"
_REGISTRATION_SHA = "c2a176c6bfbbe743ebad48716e2dc7339cf3438cc3c3639ede03fd7df892c76b"
# Published V1 schema identities. A portable verifier needs no schema directory on its host.
_SCHEMAS = {
    "schemas/cue-map-v1.schema.json": "b81044bfd6b57a669628215fb0b0ac42a54b73b7d9fb7b8b3efcfdef12359c9c",
    "schemas/forge-event-v1.schema.json": "515fdbf1b022bde6829494c7788e8ab52f29d03b625c5ecdb9140782a9844146",
    "schemas/semantic-seal-v1.schema.json": "ff11f9f3a9e97268af04523b516acdd22316eb3ccdce2f41305ba178c1c6ff8c",
    "schemas/run-bundle-v1.schema.json": "13c0623bb86fa9fc24d11b442484b418eb75c554e49d1d10ab265e0f5cd9299b",
}
_PATH = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*")


@dataclass(frozen=True, slots=True)
class BundleFileV1:
    path: str
    sha256: str
    size_bytes: int
    role: str


@dataclass(frozen=True, slots=True)
class RunBundleV1:
    schema: str
    run_id: str
    event_chain_head: str
    trace_chain_head: str
    replay_checksum: str
    canonical_payload_sha256: str
    files: tuple[BundleFileV1, ...]


@dataclass(frozen=True, slots=True)
class BundleVerification:
    valid: bool
    errors: tuple[str, ...]
    run_id: str | None = None
    canonical_payload_sha256: str | None = None
    replay_checksum: str | None = None


def _digest(raw):
    return hashlib.sha256(raw).hexdigest()


def _encoded(value):
    return canonical_json_bytes(value) + b"\n"


def _json(raw):
    return json.loads(raw.decode("utf-8"), object_pairs_hook=_unique_object)


def _read(root, name, *, pretty=False):
    raw = (root / name).read_bytes()
    value = _json(raw)
    if pretty:
        text = json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False, allow_nan=False)
        encoded = (text + "\n").encode("utf-8")
    else:
        encoded = _encoded(value)
    require(raw == encoded, f"{name}: noncanonical JSON")
    return value


def _rows(root, name):
    result = []
    with (root / name).open("rb") as stream:
        for raw in stream:
            row = _json(raw)
            require(raw == _encoded(row), f"{name}: noncanonical JSONL")
            result.append(row)
    return result


def _scan(root):
    require(stat.S_ISDIR(root.lstat().st_mode), "bundle root must be a directory")
    files, directories = set(), set()
    pending = [root]
    while pending:
        for path in pending.pop().iterdir():
            relative = path.relative_to(root).as_posix()
            require(_PATH.fullmatch(relative), "unsafe bundle path")
            mode = path.lstat().st_mode
            if stat.S_ISDIR(mode):
                directories.add(relative)
                pending.append(path)
            else:
                require(stat.S_ISREG(mode), f"{relative}: expected regular file")
                files.add(relative)
    return files, directories


def _layout(root, expected):
    files, dirs = _scan(root)
    require(files == expected, f"bundle inventory mismatch: {sorted(files ^ expected)}")
    parents = {p.as_posix() for name in expected for p in Path(name).parents if p != Path(".")}
    require(dirs == parents, f"bundle directories mismatch: {sorted(dirs ^ parents)}")


def _schema_sources(root):
    for name, digest in _SCHEMAS.items():
        require(_digest((root / name).read_bytes()) == digest, f"{name}: schema identity")


def _inventory(root):
    return SourceInventoryV1.from_wire(_read(root, _SOURCES))


def _source_symbols():
    symbols = {
        "run.opened": ("experiment", "_run_controlled_experiment"),
        "manifest.sealed": ("experiment", "_run_controlled_experiment"),
        "task.declared": ("experiment", "_prepare_children"),
        "parents.loaded": ("experiment", "_prepare_children"),
        "child.bred": ("operators", "breed_children"),
        "children.ranked": ("trial", "rank_children"),
        "rollback.snapshot_captured": ("rollback", "RollbackGuard.__enter__"),
        "rollback.restored": ("rollback", "RollbackGuard.__exit__"),
        "admission.prepared": ("trial", "run_search"),
        "admission.committed": ("trial", "run_search"),
        "lineage.edge_created": ("library", "LearningLibrary.record_outcome"),
        "prior.verified_updated": ("library", "LearningLibrary.family_priors"),
    }
    for kind in ("case_started", "case_passed", "case_failed", "suite.passed", "suite.failed"):
        symbols["public." + kind] = ("evaluation", "evaluate_cases")
    for kind in ("access_consumed", "suite.passed", "suite.failed"):
        symbols["hidden." + kind] = ("hidden_gate", "HiddenVerifier.verify")
    return symbols


def _check_source_refs(root, inventory, events):
    if isinstance(root, _PrivateStage):
        # Staging is descriptor-backed. Reconstruct Task 4's inventory from the pinned files.
        exclusions = []
        for source in inventory.files:
            raw = (root / ("source/" + source.path)).read_bytes()
            require(SourceFileV1.from_bytes(source.path, raw) == source, "source bytes or line count mismatch")
            if source.path == _INDEX_PATH:
                exclusions.append(_cached_index_span(raw, source))
        require(tuple(exclusions) == inventory.exclusions, "source exclusion span mismatch")
    else:
        require(verify_source_inventory(inventory, root / "source"), "source bytes or exclusion span mismatch")
    sources = {f.path: f for f in inventory.files}
    spans = {}
    symbols = _source_symbols()
    for event in events:
        module, symbol = symbols[event["event_type"]]
        path = f"src/ancestral_forge/{module}.py"
        if (module, symbol) not in spans:
            require(path in sources, "event source absent from shipped inventory")
            node = ast.parse((root / ("source/" + path)).read_bytes())
            for name in symbol.split("."):
                found = [n for n in node.body if isinstance(n, (ast.ClassDef, ast.FunctionDef)) and n.name == name]
                require(len(found) == 1, "event source definition missing or ambiguous")
                node = found[0]
            start = min([node.lineno, *(d.lineno for d in node.decorator_list)])
            spans[module, symbol] = dict(path=path, start_line=start, end_line=node.end_lineno,
                                         file_sha256=sources[path].file_sha256)
        match(event["source_ref"], spans[module, symbol], f"{event['event_type']}: source span mismatch")


def _executable_lines(root, inventory):
    lines = {}
    for source in inventory.files:
        raw = (root / ("source/" + source.path)).read_bytes()
        code = compile(raw, source.path, "exec", dont_inherit=True)
        pending = [code]
        covered = set()
        while pending:
            current = pending.pop()
            covered.update(line for start, end, line in current.co_lines() if end > start and line is not None)
            pending.extend(c for c in current.co_consts if isinstance(c, CodeType))
        lines[source.path] = covered
    return lines


def _verify_capture(root, observed_digest, request, registration):
    run_root = (root.live.path if isinstance(root, _PrivateStage) else root).resolve()
    scratch = Path(tempfile.gettempdir()).resolve()
    if scratch.is_relative_to(run_root):
        scratch = Path("/tmp").resolve()
        require(not scratch.is_relative_to(run_root), "trace reproduction requires an independent scratch directory")
    expected = expected_capture(request, _encoded(registration), installed_revision(), scratch)
    require(observed_digest == expected, "execution trace differs from installed Forge reproduction")


def _check_trace(root, inventory, events, projected_seal, request, registration):
    require(verify_trace(root / _TRACE, inventory, run_id=events[0]["run_id"]), "invalid line trace")
    executable = _executable_lines(root, inventory)
    semantic_head = "0" * 64
    semantic_jsonl = hashlib.sha256()
    capture = hashlib.sha256()
    # Task 4 verifies the line chain and inventory. Close each context against this event stream.
    seq = -1
    for raw in _trace_lines(root / _TRACE, inventory.trace_anchor.gzip_sha256):
        pulse = json.loads(raw)
        require(pulse["line"] in executable[pulse["path"]], "trace references a non-executable line")
        if not (seq < 0 and pulse["event_id"] is None):
            if seq < 0 or pulse["event_id"] != events[seq]["event_id"]:
                seq += 1
            require(seq < len(events), "trace refers beyond event stream")
            e = events[seq]
            require(pulse["event_id"] == e["event_id"] and pulse["caused_by"] == e["caused_by"]
                    and pulse["phase"] == e["event_type"].split(".")[0], "trace event context mismatch")
        add_pulse(capture, pulse["path"], pulse["file_sha256"], pulse["line"], seq)
        if seq == len(events) - 1:
            pulse["event_id"] = projected_seal["event_id"]
            pulse["prev_hash"] = semantic_head
            del pulse["trace_hash"]
            pulse["trace_hash"] = canonical_sha256(pulse)
            raw = _encoded(pulse)
        semantic_head = pulse["trace_hash"]
        semantic_jsonl.update(raw)
    require(seq == len(events)-1, "trace does not cover the sealed event sequence")
    _verify_capture(root, capture.hexdigest(), request, registration)
    return dict(run_id=inventory.trace_anchor.run_id, record_count=inventory.trace_anchor.record_count,
                final_head=semantic_head, jsonl_sha256=semantic_jsonl.hexdigest())


def _check_public_custody(root, disclosure):
    provisional = (root / _EVENTS).read_bytes() + (root / _COMMITMENTS).read_bytes()
    for pack in disclosure.values():
        for secret in (pack["salt_hex"], *(case["case_id"] for case in pack["fixtures"])):
            require(secret.encode() not in provisional, "premature held-out disclosure")
        for fixture in pack["fixtures"]:
            require(canonical_json_bytes(fixture) not in provisional, "premature held-out fixture")


def _disclosures(root, state, registered, registration, disclosure):
    commitments = _read(root, _COMMITMENTS)
    packs = {task.task_id for task in state.tasks}
    require(commitments.keys() == disclosure.keys() == packs, "held-out pack coverage")
    seed = state.request.seed
    if seed == registration["reference_seed"]:
        expected_salt = registration["fixture_sets"]["seed_33_commitment_salt_hex"]
    else:
        expected_salt = hashlib.sha256(b"forge-phase-a-local-study-salt-v1\0" + seed.to_bytes(4, "big")).hexdigest()
    for task, (_, hidden) in zip(state.tasks, registered, strict=True):
        pack = disclosure[task.task_id]
        require(pack.keys() == {"fixtures", "salt_hex", "commitment_sha256"}, "disclosure fields")
        salt = pack["salt_hex"]
        require(salt == expected_salt, "held-out salt differs from run registration")
        fixtures = [asdict(case) for case in hidden]
        match(pack["fixtures"], fixtures, "disclosed V1 fixtures")
        digest = commit_heldout(hidden, bytes.fromhex(salt)).commitment_sha256
        match(commitments[task.task_id], {"commitment_sha256": digest}, "held-out commitment")
        require(task.heldout_commitment_sha256 == pack["commitment_sha256"] == digest, "held-out opening")
    return commitments


def _sqlite_projection(path):
    # Compare the SQLite catalog before selecting rows from the two registered tables.
    catalog = "SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name"
    with closing(sqlite3.connect(":memory:")) as reference:
        reference.executescript(LIBRARY_SCHEMA)
        schema = reference.execute(catalog).fetchall()
    uri = path.absolute().as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(uri, uri=True)) as conn:
        conn.execute("PRAGMA trusted_schema = OFF")
        conn.execute("PRAGMA query_only = ON")
        require(conn.execute(catalog).fetchall() == schema, f"{path.name}: SQLite catalog")
        require(conn.execute("PRAGMA integrity_check").fetchall() == [("ok",)], f"{path.name}: SQLite integrity")
        conn.row_factory = sqlite3.Row
        return {name: [dict(row) for row in conn.execute(f"SELECT * FROM {name} ORDER BY child_id")]
                for name in ("outcomes", "lineage_edges")}


def _close_evidence(root, state, registered, receipts, registration):
    """Reconstruct every receipt, report field, durable outcome and edge from trial evidence."""
    prior = {family.value: 1 for family in MutationFamily}
    children, hidden_packs, descriptors = {}, {}, {}
    pool = registration["candidate_pool"]
    for event_task, (task, hidden), prefix in zip(state.tasks, registered, ("training", "held_out"), strict=True):
        require(event_task.task_id == task.task_id and event_task.problem_family == task.problem_family
                and event_task.public_case_set_sha256 == canonical_sha256([asdict(c) for c in task.public_cases]),
                "task registration")
        approved = breed_children(task, tuple(pool[prefix + "_parent_ids"]))
        for candidate, recorded in zip(approved, event_task.children, strict=True):
            match(asdict(recorded), {k: getattr(candidate, k) for k in asdict(recorded)}, "candidate identity")
            children[candidate.child_id] = candidate
        hidden_packs[task.task_id] = hidden
        descriptors[task.task_id] = dict(task_id=task.task_id, low=task.low, high=task.high,
            public_case_labels=[c.case_id for c in task.public_cases],
            hidden_case_set_sha256=canonical_sha256([asdict(c) for c in hidden]),
            candidate_set_sha256=_candidate_set_sha256(approved))
        require(descriptors[task.task_id]["candidate_set_sha256"] == pool[prefix + "_candidate_set_sha256"]
                and descriptors[task.task_id]["hidden_case_set_sha256"] == registration["fixture_sets"][prefix + "_hidden_case_set_sha256"],
                "V1 candidate and hidden fixture registration")
    require(len(receipts) == 2 * len(state.trials), "receipt coverage")
    previous = "0" * 64
    summaries, sqlite = {}, {}
    offset = 0
    for ranking in state.rankings:
        trials = []
        outcomes, edges = [], []
        descriptor = descriptors[ranking.task_id]
        for trial in (t for t in state.trials if t.arm == ranking.arm):
            child = children[trial.child_id]
            public = evaluate_cases(child, trial.public_fixtures)
            match([asdict(c) for c in trial.public_cases], [asdict(c) for c in public.cases], "public evaluations")
            hidden = evaluate_cases(child, hidden_packs[trial.task_id]) if public.passed else None
            if hidden is not None:
                match([trial.hidden_passed, trial.hidden_passed_count, trial.hidden_total],
                      [hidden.passed, hidden.passed_count, hidden.total], "disclosed hidden evaluation")
            base = dict(child_id=child.child_id, lineage_sha256=child.lineage_sha256, status=trial.status)
            family = dict(problem_family=child.problem_family, mutation_family=child.mutation_family)
            accesses = int(hidden is not None)
            evidence = dict(**base, **family, schema="ancestral_program_forge_trial/v1", task_id=trial.task_id,
                strategy=ranking.strategy, seed=state.request.seed, void_blessing=child.void_blessing,
                parent_ids=child.parent_ids, source_sha256=child.source_sha256, terminal_reason=trial.terminal_reason,
                selection_hidden_accesses=0, hidden_access_count=accesses, public=_evaluation_payload(public),
                hidden=_evaluation_payload(hidden) if hidden is not None else None,
                rollback=dict(before_sha256=trial.before_sha256, after_sha256=trial.before_sha256, restored=True))
            require(canonical_sha256(evidence) == trial.trial_id, "PREPARED trial evidence identity")
            prepared = dict(evidence, trial_id=trial.trial_id, admission_state="PREPARED")
            committed = dict(**base, schema="ancestral_program_forge_admission/v1", trial_id=trial.trial_id,
                             admission_state="COMMITTED", prepared_receipt_hash=trial.prepared_receipt_hash)
            for payload, expected_hash in ((prepared, trial.prepared_receipt_hash), (committed, trial.receipt_hash)):
                row = dict(seq=offset, prev_hash=previous, payload=payload)
                previous = canonical_sha256(row)
                require(previous == expected_hash, "receipt event closure")
                match(receipts[offset], dict(row, entry_hash=previous), "V1 receipt contents")
                offset += 1
            edge = dict(child_id=child.child_id, lineage_sha256=child.lineage_sha256, **family,
                        parent_ids_json=canonical_json_bytes(child.parent_ids).decode())
            outcomes.append(dict(edge, status=trial.status, public_passed=int(public.passed),
                selection_hidden_accesses=0, hidden_passed=None if hidden is None else int(hidden.passed),
                hidden_access_count=accesses, terminal_reason=trial.terminal_reason))
            if trial.status == "GOLD":
                require(trial.edge_hash == canonical_sha256(edge), "GOLD edge digest")
                edges.append(edge)
                if ranking.arm == "training":
                    prior[child.mutation_family] += 1
            trials.append(dict(**base, mutation_family=child.mutation_family, public_passed=public.passed,
                hidden_access_count=accesses, hidden_passed=trial.hidden_passed, rollback_restored=True,
                receipt_hash=trial.receipt_hash))
        db = _sqlite_projection(root / f"v1/{ranking.arm}-library.sqlite3")
        match(db, {k: sorted(rows, key=lambda r:r["child_id"]) for k,rows in (
            ("outcomes", outcomes), ("lineage_edges", edges))}, f"{ranking.arm}: SQLite admission evidence")
        sqlite[ranking.arm] = db
        winner = trials[-1] if trials[-1]["status"] == "GOLD" else None
        summaries[ranking.arm] = dict(strategy=ranking.strategy, trial_count=len(trials), trials=trials,
            winner_family=winner["mutation_family"] if winner else None, winner_status="GOLD" if winner else None,
            candidate_set_sha256=descriptor["candidate_set_sha256"], hidden_case_set_sha256=descriptor["hidden_case_set_sha256"])
    training, held = state.tasks
    training_summary = summaries.pop("training") | descriptors[training.task_id]
    counts = {f"{k}_trials": v["trial_count"] for k,v in summaries.items()}
    comparison = dict(counts, lineage_beats_fixed=counts["lineage_trials"] < counts["fixed_trials"],
                      verified_prior_for_winner=prior[MutationFamily.ORDERED_THRESHOLD_STATE_RETENTION.value])
    expected = dict(schema="ancestral_program_forge_experiment/v1", seed=state.request.seed,
        problem_family=training.problem_family, training=training_summary, held_out=descriptors[held.task_id],
        verified_training_priors=prior, controls=summaries, comparison=comparison,
        receipt_chain=dict(valid=True, entries=offset, head_hash=previous))
    match(_read(root, _REPORT, pretty=True), expected, "V1 report evidence")
    return expected, sqlite


def _claims(state, events, report):
    committed = [e for e in events if e["event_type"] == "admission.committed"]
    claims = []
    reproduction = f"python3 -m ancestral_forge.cli run --seed {state.request.seed} --output reproduced-v1"
    for trial, event in zip(state.trials, committed, strict=True):
        claims.append(dict(claim_id="admission:" + trial.trial_id, status="SUPPORTED",
            effect=f"{trial.arm} recorded {trial.child_id} as {trial.status}.", limitations="This trial and fixture pack.",
            supporting_receipts=[trial.prepared_receipt_hash, trial.receipt_hash], contradicting_receipts=[],
            event_ids=[event["event_id"]], analysis_source=event["source_ref"],
            reproduction_command=reproduction))
    result = report["comparison"]
    supporters = result["lineage_beats_fixed"]
    refs = [t.receipt_hash for t in state.trials if t.arm in ("lineage","fixed")]
    claims.append(dict(claim_id="lineage-fewer-trials-than-fixed", status="SUPPORTED" if supporters else "COUNTEREVIDENCE",
        effect=f"Lineage took {result['lineage_trials']} trials and fixed took {result['fixed_trials']} trials.",
        limitations="The comparison covers the two controls in this run.", supporting_receipts=refs if supporters else [],
        contradicting_receipts=[] if supporters else refs, event_ids=[events[-1]["event_id"]],
        analysis_source=events[-1]["source_ref"], reproduction_command=reproduction))
    return dict(schema="ancestral_program_forge_claims/v1", run_id=state.run_id, claims=claims)


def _derive(root, inventory):
    events = _rows(root, _EVENTS)
    disclosure = _read(root, _DISCLOSURE)
    _check_public_custody(root, disclosure)
    state = replay_events(events)
    if isinstance(root, _PrivateStage):
        # The receipt rows are reconstructed and checked in _close_evidence below.
        expected = {name: _digest((root / ("v1/" + name)).read_bytes()) for name in _ARTIFACT_NAMES}
        match(_read(root, "v1/manifest.json", pretty=True),
              dict(schema="ancestral_program_forge_manifest/v1", files=expected), "V1 manifest inventory")
    else:
        v1 = verify_experiment(root / "v1")
        require(v1.manifest_valid and v1.receipt_chain_valid, f"invalid V1 evidence: {v1.errors}")
    require(compare_v1_reports(root / _REPORT, root / _COMPAT).passed, "V1 compatibility report")
    _read(root, "v1/manifest.json", pretty=True)
    require(events[-1]["payload"]["manifest_sha256"] == _digest((root / "v1/manifest.json").read_bytes()),
            "manifest.sealed identity")
    train, train_hidden, held, held_hidden = _fixtures()
    registered = ((train, train_hidden), (held, held_hidden))
    registration = _read(root, _REGISTRATION)
    require(canonical_sha256(registration) == _REGISTRATION_SHA, "changed V1 experiment registration")
    commitments = _disclosures(root, state, registered, registration, disclosure)
    receipts = _rows(root, "v1/receipts.jsonl")
    report, sqlite = _close_evidence(root, state, registered, receipts, registration)
    _schema_sources(root)
    _check_source_refs(root, inventory, events)
    raw_prefix = events[:-1]
    projected_seal = semantic_seal(events[-1])
    require(verify_semantic_seal(raw_prefix, projected_seal), "invalid semantic manifest seal")
    semantic_trace = _check_trace(root, inventory, events, projected_seal, state.request, registration)
    cues = asdict(CueMapV1.from_world_map())
    claims = _claims(state, events, report)
    replay = asdict(state)
    payload = dict(run_id=state.run_id, registration=registration, registration_sha256=_REGISTRATION_SHA,
                   report=report, compatibility_report=report, events=raw_prefix, semantic_seal=projected_seal,
                   receipts=receipts, commitments=commitments, disclosure=disclosure, cue_map=cues,
                   claims=_claims(state, [*raw_prefix, projected_seal], report),
                   source_inventory=dict(asdict(inventory), trace_anchor=None), trace_anchor=semantic_trace,
                   replay_state=replay, sqlite=sqlite)
    canonical = dict(schema="ancestral_program_forge_canonical_payload/v1", payload=payload,
                     payload_sha256=canonical_sha256(payload))
    return {"cue-map.json": cues, "claims.json": claims, "canonical-payload.json": canonical,
            "replay-state.json": replay}, events[-1]["event_hash"]


def _all_files(inventory):
    return _INPUTS | _DERIVED | _SCHEMAS.keys() | {_MANIFEST, _REGISTRATION} | {"source/" + f.path for f in inventory.files}


def _file_entries(root, inventory):
    files = []
    for name in sorted(_all_files(inventory) - {_MANIFEST}):
        raw = (root / name).read_bytes()
        role = name.split("/")[0] if "/" in name else name.removesuffix(".json")
        if name == _REGISTRATION:
            role = "registration"
        files.append(BundleFileV1(name, _digest(raw), len(raw), role))
    return tuple(files)


def _manifest(inventory, derived, files, raw_event_head):
    state = derived["replay-state.json"]
    return RunBundleV1("ancestral_program_forge_run_bundle/v1", state["run_id"], raw_event_head,
                       inventory.trace_anchor.final_head, state["checksum"],
                       derived["canonical-payload.json"]["payload_sha256"], files)


def _file_revision(info):
    # Link counts and filesystem metadata can change independently of an inode's evidence bytes.
    return info.st_dev, info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns


def _parents(names):
    return {p for n in names for p in Path(n).parents if p != Path(".")}


def _check_root(root, fd):
    require(os.path.samestat(os.fstat(fd), os.stat(root, follow_symlinks=False)), "run directory replaced")


def _open_locked_run(root, stack, lock):
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    stack.callback(os.close, fd)
    try:
        fcntl.flock(fd, lock | fcntl.LOCK_NB)
    except BlockingIOError as exc:
        raise ValueError("run directory is in use") from exc
    # A forked child can keep this open file description alive after our close.
    stack.callback(fcntl.flock, fd, fcntl.LOCK_UN)
    _check_root(root, fd)
    return fd


class _PinnedRun:
    """Retain open descriptors for every checked inode until the final publication check."""

    def __init__(self, root, stack):
        self.path = root
        self.stack = stack
        self.kernel_rename = _directory_publication()
        root_fd = _open_locked_run(root, stack, fcntl.LOCK_EX)
        self.dirs = {Path("."): root_fd}
        self.files = {}
        self.digests = {}
        self.generated = []
        self.stage = None

    def open(self, path, *, directory=False, parent=None):
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
        if directory:
            flags |= os.O_DIRECTORY
        fd = os.open(path, flags, dir_fd=parent)
        self.stack.callback(os.close, fd)
        if not directory:
            require(stat.S_ISREG(os.fstat(fd).st_mode), "expected regular file")
        return fd

    def snapshot(self, stage):
        for relative in sorted(_parents(_INPUTS)):
            fd = self.open(relative.name, directory=True, parent=self.dirs[relative.parent])
            self.dirs[relative] = fd
        for name in sorted(_INPUTS):
            relative = Path(name)
            fd = self.open(relative.name, parent=self.dirs[relative.parent])
            self.files[relative] = fd, _file_revision(os.fstat(fd))
            with os.fdopen(os.dup(fd), "rb") as src:
                raw = src.read()
            self.digests[relative] = _digest(raw)
            stage.write(relative, raw)
        self.check()

    def check_root(self):
        _check_root(self.path, self.dirs[Path(".")])

    def check(self):
        self.check_root()
        children = {p: set() for p in self.dirs}
        if self.stage is not None:
            self.stage.check_name()
            children[Path(".")].add(self.stage.name)
        for path, fd in self.dirs.items():
            if path != Path("."):
                info = os.stat(path.name, dir_fd=self.dirs[path.parent], follow_symlinks=False)
                require(os.path.samestat(info, os.fstat(fd)), f"directory replaced: {path}")
                children[path.parent].add(path.name)
        for path, (fd, revision) in self.files.items():
            with os.fdopen(os.dup(fd), "rb") as stream:
                stream.seek(0)
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            info = os.stat(path.name, dir_fd=self.dirs[path.parent], follow_symlinks=False)
            require(_file_revision(info) == revision == _file_revision(os.fstat(fd)), f"file revision changed: {path}")
            require(digest == self.digests[path], f"file differs from validated snapshot: {path}")
            children[path.parent].add(path.name)
        for path, fd in self.dirs.items():
            require(set(os.listdir(fd)) == children[path], f"bundle directory inventory changed: {path}")

    def publish(self, stage, stage_fd, name):
        top = stage.entries[Path(name)]
        for path, node in stage.entries.items():
            if not path.parts or path.parts[0] != name:
                continue
            if node.children is not None:
                self.dirs[path] = node.fd
            else:
                self.files[path] = node.fd, _file_revision(os.fstat(node.fd))
        self.generated.append((name, top))
        _publish(stage_fd, self.dirs[Path(".")], name, directory=top.children is not None, kernel=self.kernel_rename)
        if top.children is not None:
            del stage.node.children[name]

    def discard_outputs(self):
        if not self.generated:
            return
        recovery = _PrivateStage(self, prefix=".forge-recovery-")
        try:
            _discard_entries(self.dirs[Path(".")], reversed(self.generated), self.kernel_rename,
                             destination=recovery.node.fd)
        finally:
            preserved = os.listdir(recovery.node.fd)
            if preserved:
                raise ValueError(f"cleanup preserved replacements in {recovery.name}: {sorted(preserved)}")
            recovery.close()


@dataclass
class _OwnedNode:
    fd: int
    children: dict | None = None


def _restore_claim(parent, quarantine, name, kernel, destination):
    try:
        _exclusive_move(destination, quarantine, parent, name, kernel)
    except FileExistsError as exc:
        raise ValueError(f"replacement preserved at {quarantine}; {name} is occupied") from exc


def _claim_for_cleanup(parent, name, node, kernel, destination):
    """Move and identify the current entry while holding the exclusive run lock."""
    quarantine = ".forge-quarantine-" + secrets.token_hex(24)
    try:
        _exclusive_move(parent, name, destination, quarantine, kernel)
    except FileNotFoundError:
        return None
    info = os.stat(quarantine, dir_fd=destination, follow_symlinks=False)
    if not os.path.samestat(info, os.fstat(node.fd)):
        _restore_claim(parent, quarantine, name, kernel, destination)
        raise ValueError(f"replacement preserved during cleanup of {name}")
    return quarantine


def _discard_owned(parent, name, node, kernel, destination):
    quarantine = _claim_for_cleanup(parent, name, node, kernel, destination)
    if quarantine is None:
        return False
    try:
        if node.children is None:
            os.unlink(quarantine, dir_fd=destination)
        else:
            # Known children are claimed individually. Unexpected contents prevent rmdir.
            _discard_entries(node.fd, reversed(node.children.items()), kernel)
            os.rmdir(quarantine, dir_fd=destination)
    except BaseException:
        _restore_claim(parent, quarantine, name, kernel, destination)
        raise
    return True


def _discard_entries(parent, entries, kernel, *, destination=None):
    if destination is None:
        destination = parent
    errors = []
    for name, node in entries:
        try:
            _discard_owned(parent, name, node, kernel, destination)
        except (OSError, ValueError) as exc:
            errors.append(str(exc))
    require(not errors, "cleanup: " + " / ".join(errors))


class _PrivateStage:
    """An in-run directory and its known entries under the exclusive run lock."""

    def __init__(self, live, *, prefix=".forge-stage-"):
        self.live = live
        self.parent = live.dirs[Path(".")]
        self.name = prefix + secrets.token_hex(24)
        self.node = self._mkdir(self.parent, self.name)
        self.entries = {Path("."): self.node}

    def _mkdir(self, parent, name, mode=0o700):
        os.mkdir(name, mode, dir_fd=parent)
        # The exclusive run lock owns the newly created, still-empty name before
        # its descriptor exists. rmdir requires no spare descriptor on EMFILE.
        created = None
        try:
            created = os.stat(name, dir_fd=parent, follow_symlinks=False)
            fd = self.live.open(name, parent=parent, directory=True)
            require(os.path.samestat(created, os.fstat(fd))
                    and not os.listdir(fd), "new staging directory changed")
        except BaseException:
            if created is None or os.path.samestat(created, os.stat(name, dir_fd=parent, follow_symlinks=False)):
                os.rmdir(name, dir_fd=parent)
            raise
        return _OwnedNode(fd, {})

    def check_name(self):
        info = os.stat(self.name, dir_fd=self.parent, follow_symlinks=False)
        require(os.path.samestat(info, os.fstat(self.node.fd)), "private stage replaced")

    def write(self, relative, raw):
        path = Path(relative)
        parent = self.node
        for directory in reversed(path.parents):
            if directory not in self.entries:
                node = self._mkdir(parent.fd, directory.name, mode=0o777)
                self.entries[directory] = parent.children[directory.name] = node
            parent = self.entries[directory]
        fd = os.open(path.name, os.O_RDWR | os.O_NOFOLLOW | os.O_CREAT | os.O_EXCL, 0o666, dir_fd=parent.fd)
        self.live.stack.callback(os.close, fd)
        node = _OwnedNode(fd)
        self.entries[path] = parent.children[path.name] = node
        with os.fdopen(os.dup(fd), "wb") as writer:
            writer.write(raw)
            writer.flush()
            os.fsync(writer.fileno())

    def __truediv__(self, relative):
        # Path-based stdlib readers (including SQLite's read-only URI) reopen this exact descriptor.
        node = self.entries[Path(relative)]
        require(node.children is None, "expected staged file")
        os.lseek(node.fd, 0, os.SEEK_SET)
        alias = Path("/proc/self/fd" if sys.platform.startswith("linux") else "/dev/fd") / str(node.fd)
        with alias.open("rb") as view:
            require(os.path.samestat(os.fstat(view.fileno()), os.fstat(node.fd)), "staging descriptor alias changed")
        return alias

    def check(self, expected):
        require({p.as_posix() for p,n in self.entries.items() if n.children is None} == expected,
                "staged inventory mismatch")
        for node in self.entries.values():
            if node.children is not None:
                require(set(os.listdir(node.fd)) == set(node.children), "private stage membership changed")
                for name, child in node.children.items():
                    info = os.stat(name, dir_fd=node.fd, follow_symlinks=False)
                    require(os.path.samestat(info, os.fstat(child.fd)), "private stage entry replaced")

    def close(self):
        require(_discard_owned(self.parent, self.name, self.node, self.live.kernel_rename, self.parent),
                "private staging name disappeared during cleanup")


def _directory_publication():
    # POSIX rename() can overwrite an empty directory. Both supported kernels expose an exclusive variant.
    if sys.platform == "darwin":
        symbol, flag = "renameatx_np", 0x00000004  # RENAME_EXCL
    elif sys.platform.startswith("linux"):
        symbol, flag = "renameat2", 1  # RENAME_NOREPLACE
    else:
        raise ValueError(f"exclusive directory publication is unsupported on {sys.platform}")
    rename = getattr(ctypes.CDLL(None, use_errno=True), symbol, None)
    require(rename is not None, f"exclusive directory publication requires libc.{symbol}")
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    return rename, symbol, flag


def _exclusive_move(src_fd, src_name, dst_fd, dst_name, kernel):
    rename, symbol, flag = kernel
    if rename(src_fd, os.fsencode(src_name), dst_fd, os.fsencode(dst_name), flag):
        error = ctypes.get_errno()
        if error in (errno.ENOSYS, errno.EINVAL, errno.ENOTSUP):
            raise ValueError(f"kernel or filesystem does not support exclusive {symbol} publication")
        raise OSError(error, os.strerror(error), dst_name)


def _publish(stage_fd, root_fd, name, *, directory, kernel):
    if directory:
        _exclusive_move(stage_fd, name, root_fd, name, kernel)
    else:
        os.link(name, name, src_dir_fd=stage_fd, dst_dir_fd=root_fd, follow_symlinks=False)


def _build_snapshot(stage):
    inventory = _inventory(stage)
    for source in inventory.files:
        path = REPOSITORY_ROOT / source.path
        require(path.resolve(strict=True) == path and stat.S_ISREG(path.lstat().st_mode), "unsafe source path")
        raw = path.read_bytes()
        require(_digest(raw) == source.file_sha256, "source revision differs from observed bytes")
        stage.write("source/" + source.path, raw)
    for name in _SCHEMAS:
        stage.write(name, (REPOSITORY_ROOT / name).read_bytes())
    stage.write(_REGISTRATION, registered_study_bytes())
    derived, raw_head = _derive(stage, inventory)
    for name, value in derived.items():
        stage.write(name, _encoded(value))
    stage.check(_all_files(inventory) - {_MANIFEST})
    manifest = _manifest(inventory, derived, _file_entries(stage, inventory), raw_head)
    stage.write(_MANIFEST, _encoded(asdict(manifest)))
    return manifest


def _compile(root):
    root = root.absolute()
    with ExitStack() as stack:
        live = _PinnedRun(root, stack)
        stage = live.stage = _PrivateStage(live)
        try:
            try:
                live.snapshot(stage)
                manifest = _build_snapshot(stage)
                live.digests.update({Path(f.path): f.sha256 for f in manifest.files})
                live.digests[Path(_MANIFEST)] = _digest(_encoded(asdict(manifest)))
                live.check()
                for name in ("source", "schemas", "research", *sorted(_DERIVED)):
                    live.publish(stage, stage.node.fd, name)
                live.check()
                live.publish(stage, stage.node.fd, _MANIFEST)
            finally:
                live.stage = None
                stage.close()
            live.check()
            # Under exclusive writer control, the checked children are still current here.
            live.check_root()
        except BaseException:
            live.discard_outputs()
            raise
        # All staged writes were synced. ExitStack attempts every release, even after
        # a callback raises. A late release error cannot undo the verified publication.
        with suppress(OSError):
            stack.close()
        return manifest


_BAD_INPUT = (OSError, TypeError, KeyError, AttributeError, ValueError, SyntaxError, OverflowError, RecursionError, sqlite3.Error)


def compile_run_bundle(run_dir: Path) -> RunBundleV1:
    """Seal the extracted run under a nonblocking exclusive directory flock.

    Keep the run pathname stable and exclude writers that ignore the advisory
    lock. Any cooperating writer must hold LOCK_EX on the run root inode
    during mutations, including writes through already open file descriptors.
    """
    try:
        return _compile(Path(run_dir))
    except _BAD_INPUT as exc:
        raise ValueError(str(exc)) from exc


def verify_run_bundle(bundle_dir: Path, *, expected_manifest: RunBundleV1 | None = None) -> BundleVerification:
    """Verify the extracted evidence under a nonblocking shared directory flock.

    Keep the bundle pathname stable and exclude writers that ignore the same
    root-lock protocol used by compile_run_bundle.
    An expected manifest binds verification to the exact compiled inventory and seal.
    """
    root = Path(bundle_dir).absolute()
    try:
        with ExitStack() as stack:
            root_fd = _open_locked_run(root, stack, fcntl.LOCK_SH)
            files, _ = _scan(root)
            require(_SOURCES in files and _MANIFEST in files, "missing source inventory or bundle seal")
            inventory = _inventory(root)
            _layout(root, _all_files(inventory))
            declared = _read(root, _MANIFEST)
            entries = _file_entries(root, inventory)
            match(declared["files"], [asdict(f) for f in entries], "unsafe, duplicate, missing or changed bundle inventory entry")
            derived, raw_event_head = _derive(root, inventory)
            for name, expected in derived.items():
                match(_read(root, name), expected, f"{name}: differs from reconstructed evidence")
            manifest = _manifest(inventory, derived, entries, raw_event_head)
            reconstructed = asdict(manifest)
            match(declared, reconstructed, "run-bundle.json: inventory or seal differs from shipped evidence")
            if expected_manifest is not None:
                match(reconstructed, asdict(expected_manifest), "verified bundle differs from expected manifest")
            _check_root(root, root_fd)
            return BundleVerification(True, (), manifest.run_id, manifest.canonical_payload_sha256, manifest.replay_checksum)
    except _BAD_INPUT as exc:
        return BundleVerification(False, (str(exc),))


def archive_run_bundle(bundle_dir: Path, archive_path: Path) -> str:
    """Write a deterministic ZIP containing the independently verified bundle."""
    root = Path(bundle_dir).absolute()
    target = Path(archive_path).absolute()
    verification = verify_run_bundle(root)
    if not verification.valid:
        raise ValueError("cannot archive an unverified run bundle")
    declared = _read(root, _MANIFEST)
    names = sorted([entry["path"] for entry in declared["files"]] + [_MANIFEST])
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".forge-archive-", delete=False) as tmp:
        temporary = Path(tmp.name)
    try:
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            for name in names:
                info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.create_system = 3
                info.external_attr = (stat.S_IFREG | 0o644) << 16
                archive.writestr(info, (root / name).read_bytes())
        os.replace(temporary, target)
    finally:
        with suppress(FileNotFoundError):
            temporary.unlink()
    return _digest(target.read_bytes())
