from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field

from .contracts import canonical_sha256


def canonical_json_bytes(value: object) -> bytes:
    """Encode a deterministic JSON value, without a file-terminating LF."""
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")


@dataclass(frozen=True)
class FeedRequestV1:
    seed: int
    narrative_focus: str

    def __post_init__(self) -> None:
        if isinstance(self.seed, bool) or not isinstance(self.seed, int):
            raise ValueError("seed must be an integer")
        if not 0 <= self.seed <= 4294967295:
            raise ValueError("seed must be in 0..4294967295")
        focus = self.narrative_focus
        if not isinstance(focus, str) or focus not in ("fixed", "random", "lineage"):
            raise ValueError("narrative_focus must be fixed, random, or lineage")


@dataclass(frozen=True)
class RunEnvelopeV1:
    request: FeedRequestV1
    run_id: str = field(init=False)

    def __post_init__(self) -> None:
        if not isinstance(self.request, FeedRequestV1):
            raise ValueError("request must be a FeedRequestV1")
        object.__setattr__(self, "run_id", "sha256:" + canonical_sha256(asdict(self.request)))
