from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, replace
from enum import Enum
from typing import Any


def canonical_sha256(value: Any) -> str:
    encoded = json.dumps(
        value,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


class ChildStatus(str, Enum):
    CANDIDATE = "CANDIDATE"
    QUARANTINE = "QUARANTINE"
    SCAR = "SCAR"
    GOLD = "GOLD"


_TERMINAL = frozenset({ChildStatus.QUARANTINE, ChildStatus.SCAR, ChildStatus.GOLD})


@dataclass(frozen=True)
class CandidateChild:
    child_id: str
    problem_family: str
    mutation_family: str
    parent_ids: tuple[str, ...]
    source_code: str
    source_sha256: str
    invariants: tuple[str, ...]
    breakpoints: tuple[str, ...]
    falsifier: str
    void_blessing: str
    lineage_sha256: str
    status: ChildStatus = ChildStatus.CANDIDATE
    terminal_reason: str | None = None

    @classmethod
    def create(
        cls,
        *,
        problem_family: str,
        mutation_family: str,
        parent_ids: tuple[str, ...],
        source_code: str,
        invariants: tuple[str, ...],
        breakpoints: tuple[str, ...],
        falsifier: str,
    ) -> CandidateChild:
        blessing = canonical_sha256(list(parent_ids))
        source_sha = hashlib.sha256(source_code.encode("utf-8")).hexdigest()
        lineage = canonical_sha256(
            {
                "breakpoints": list(breakpoints),
                "falsifier": falsifier,
                "invariants": list(invariants),
                "mutation_family": mutation_family,
                "parent_ids": list(parent_ids),
                "problem_family": problem_family,
                "source_sha256": source_sha,
                "void_blessing": blessing,
            }
        )
        return cls(
            child_id=f"child-{lineage[:16]}",
            problem_family=problem_family,
            mutation_family=mutation_family,
            parent_ids=parent_ids,
            source_code=source_code,
            source_sha256=source_sha,
            invariants=invariants,
            breakpoints=breakpoints,
            falsifier=falsifier,
            void_blessing=blessing,
            lineage_sha256=lineage,
        )

    def transition(self, target: ChildStatus, *, reason: str) -> CandidateChild:
        if self.status in _TERMINAL:
            raise ValueError(f"child is terminal in state {self.status.value}")
        if target not in _TERMINAL:
            raise ValueError(f"invalid transition target {target.value}")
        if not reason.strip():
            raise ValueError("transition reason is required")
        return replace(self, status=target, terminal_reason=reason)

    def identity_valid(self) -> bool:
        """Recompute every content-addressed identity field from its source material."""
        rebuilt = CandidateChild.create(
            problem_family=self.problem_family,
            mutation_family=self.mutation_family,
            parent_ids=self.parent_ids,
            source_code=self.source_code,
            invariants=self.invariants,
            breakpoints=self.breakpoints,
            falsifier=self.falsifier,
        )
        return (
            self.child_id == rebuilt.child_id
            and self.source_sha256 == rebuilt.source_sha256
            and self.void_blessing == rebuilt.void_blessing
            and self.lineage_sha256 == rebuilt.lineage_sha256
        )
