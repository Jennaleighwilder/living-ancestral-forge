from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from .contracts import CandidateChild, ChildStatus, canonical_sha256
from .events import ForgeEventSink
from .observation import emit_event
from .evaluation import EvaluationResult
from .hidden_gate import HiddenVerification
from .operators import MutationFamily, is_approved_candidate


class AdmissionError(ValueError):
    pass


_SCHEMA = """
CREATE TABLE IF NOT EXISTS outcomes (
    child_id TEXT PRIMARY KEY,
    lineage_sha256 TEXT NOT NULL UNIQUE,
    problem_family TEXT NOT NULL,
    mutation_family TEXT NOT NULL,
    status TEXT NOT NULL,
    parent_ids_json TEXT NOT NULL,
    public_passed INTEGER NOT NULL,
    selection_hidden_accesses INTEGER NOT NULL,
    hidden_passed INTEGER,
    hidden_access_count INTEGER NOT NULL,
    terminal_reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lineage_edges (
    lineage_sha256 TEXT PRIMARY KEY,
    child_id TEXT NOT NULL UNIQUE,
    problem_family TEXT NOT NULL,
    mutation_family TEXT NOT NULL,
    parent_ids_json TEXT NOT NULL,
    FOREIGN KEY(child_id) REFERENCES outcomes(child_id)
);

CREATE TRIGGER IF NOT EXISTS outcomes_no_update
BEFORE UPDATE ON outcomes BEGIN
    SELECT RAISE(ABORT, 'outcomes are immutable');
END;
CREATE TRIGGER IF NOT EXISTS outcomes_no_delete
BEFORE DELETE ON outcomes BEGIN
    SELECT RAISE(ABORT, 'outcomes are immutable');
END;
CREATE TRIGGER IF NOT EXISTS lineage_edges_no_update
BEFORE UPDATE ON lineage_edges BEGIN
    SELECT RAISE(ABORT, 'lineage edges are immutable');
END;
CREATE TRIGGER IF NOT EXISTS lineage_edges_no_delete
BEFORE DELETE ON lineage_edges BEGIN
    SELECT RAISE(ABORT, 'lineage edges are immutable');
END;
CREATE TRIGGER IF NOT EXISTS lineage_edges_require_verified_gold
BEFORE INSERT ON lineage_edges
WHEN NOT EXISTS (
    SELECT 1
    FROM outcomes
    WHERE outcomes.child_id = NEW.child_id
      AND outcomes.lineage_sha256 = NEW.lineage_sha256
      AND outcomes.problem_family = NEW.problem_family
      AND outcomes.mutation_family = NEW.mutation_family
      AND outcomes.parent_ids_json = NEW.parent_ids_json
      AND outcomes.status = 'GOLD'
      AND outcomes.public_passed = 1
      AND outcomes.selection_hidden_accesses = 0
      AND outcomes.hidden_passed = 1
      AND outcomes.hidden_access_count = 1
)
BEGIN
    SELECT RAISE(ABORT, 'lineage edge requires verified GOLD outcome');
END;
"""


class LearningLibrary:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._connection = sqlite3.connect(self.path)
        self._connection.row_factory = sqlite3.Row
        self._connection.execute("PRAGMA foreign_keys = ON")
        self._connection.executescript(_SCHEMA)
        self._connection.commit()

    def __enter__(self) -> LearningLibrary:
        return self

    def __exit__(self, exc_type, exc, traceback) -> bool:
        self.close()
        return False

    def close(self) -> None:
        self._connection.close()

    def record_outcome(
        self,
        child: CandidateChild,
        verification: HiddenVerification | None,
        *,
        public_evaluation: EvaluationResult,
        selection_hidden_accesses: int,
    ) -> None:
        if not child.identity_valid():
            raise AdmissionError("child identity does not match its content-addressed fields")
        if not is_approved_candidate(child):
            raise AdmissionError("child is not an approved bounded candidate")
        if child.status is ChildStatus.CANDIDATE:
            raise AdmissionError("child must be terminal before admission")
        if public_evaluation.child_id != child.child_id or (
            public_evaluation.lineage_sha256 != child.lineage_sha256
        ):
            raise AdmissionError("public evaluation identity does not match child")
        if selection_hidden_accesses != 0:
            raise AdmissionError("selection must have zero hidden accesses")
        if verification is not None:
            if verification.child_id != child.child_id or (
                verification.lineage_sha256 != child.lineage_sha256
            ):
                raise AdmissionError("hidden verification lineage does not match child")
            if verification.access_count != 1:
                raise AdmissionError("hidden verification must have exactly one access")
            if verification.evaluation.child_id != child.child_id or (
                verification.evaluation.lineage_sha256 != child.lineage_sha256
            ):
                raise AdmissionError("hidden evaluation identity does not match child")
        if child.status is ChildStatus.GOLD and (
            not public_evaluation.passed
        ):
            raise AdmissionError("GOLD requires a passing public evaluation")
        if child.status is ChildStatus.GOLD and (
            verification is None or not verification.evaluation.passed
        ):
            raise AdmissionError("GOLD requires a passing one-shot hidden verification")
        if child.status is ChildStatus.SCAR and verification is not None and (
            verification.evaluation.passed
        ):
            raise AdmissionError("SCAR cannot carry a passing hidden verification")

        hidden_passed = (
            None if verification is None else int(verification.evaluation.passed)
        )
        hidden_access_count = 0 if verification is None else verification.access_count
        parent_ids_json = json.dumps(list(child.parent_ids), separators=(",", ":"))
        try:
            self._connection.execute("BEGIN IMMEDIATE")
            self._connection.execute(
                """
                INSERT INTO outcomes (
                    child_id, lineage_sha256, problem_family, mutation_family,
                    status, parent_ids_json, public_passed,
                    selection_hidden_accesses, hidden_passed,
                    hidden_access_count, terminal_reason
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    child.child_id,
                    child.lineage_sha256,
                    child.problem_family,
                    child.mutation_family,
                    child.status.value,
                    parent_ids_json,
                    int(public_evaluation.passed),
                    selection_hidden_accesses,
                    hidden_passed,
                    hidden_access_count,
                    child.terminal_reason or "",
                ),
            )
            if child.status is ChildStatus.GOLD:
                self._connection.execute(
                    """
                    INSERT INTO lineage_edges (
                        lineage_sha256, child_id, problem_family,
                        mutation_family, parent_ids_json
                    ) VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        child.lineage_sha256,
                        child.child_id,
                        child.problem_family,
                        child.mutation_family,
                        parent_ids_json,
                    ),
                )
            self._connection.commit()
        except Exception:
            self._connection.rollback()
            raise

    def observe_committed_lineage(
        self, child: CandidateChild, receipt_hash: str, *, event_sink: ForgeEventSink,
    ) -> None:
        """Read the durable edge after the COMMITTED receipt, in this search's isolated library."""
        edge = self._connection.execute(
            "SELECT * FROM lineage_edges WHERE child_id = ?", (child.child_id,)
        ).fetchone()
        refs = (f"receipt:{receipt_hash}", f"lineage:{child.lineage_sha256}")
        emit_event(
            event_sink, "lineage.edge_created", LearningLibrary.record_outcome, refs=refs,
            child_id=edge["child_id"], parent_ids=json.loads(edge["parent_ids_json"]),
            lineage_sha256=edge["lineage_sha256"], edge_hash=canonical_sha256(dict(edge)),
        )
        prior = self.family_priors(child.problem_family)[child.mutation_family]
        emit_event(
            event_sink, "prior.verified_updated", LearningLibrary.family_priors, refs=refs,
            mutation_family=child.mutation_family, prior_before=prior - 1, prior_after=prior,
            outcome_id=child.child_id,
        )

    def outcomes(self) -> list[dict[str, object]]:
        rows = self._connection.execute(
            "SELECT * FROM outcomes ORDER BY rowid"
        ).fetchall()
        return [dict(row) for row in rows]

    def lineage_edges(self) -> list[dict[str, object]]:
        rows = self._connection.execute(
            "SELECT * FROM lineage_edges ORDER BY rowid"
        ).fetchall()
        return [dict(row) for row in rows]

    def family_priors(self, problem_family: str) -> dict[str, int]:
        priors = {family.value: 1 for family in MutationFamily}
        rows = self._connection.execute(
            """
            SELECT mutation_family, COUNT(*) AS verified_edges
            FROM lineage_edges
            WHERE problem_family = ?
            GROUP BY mutation_family
            """,
            (problem_family,),
        ).fetchall()
        for row in rows:
            priors[str(row["mutation_family"])] = 1 + int(row["verified_edges"])
        return priors
