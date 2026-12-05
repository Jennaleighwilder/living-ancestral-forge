"""Hash-bound adapter from Jennifer's Mirror feature engine to a dossier packet."""

from __future__ import annotations

import hashlib
import stat
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_EVEN
from pathlib import Path
from typing import Callable, Mapping, Sequence

from .canonical import contract_digest
from .mirror_dossier import build_mirror_signal_packet


_DIGEST_PREFIX = "sha256:"
_SCORE_FIELDS = frozenset(
    {
        "bypass_score",
        "bypass_trend",
        "frame_consistency",
        "frame_shift_rate",
        "void_score",
        "vocab_void",
        "hedge_void",
        "structural_void",
        "witness_void",
        "depth_score",
        "depth_trend",
        "dyad_loop_risk",
        "dyad_regulation",
        "dyad_protest_bias",
    }
)


class MirrorEngineError(ValueError):
    """The configured Mirror engine is unavailable, changed, or incompatible."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise MirrorEngineError(message)


def _stable_source(path: Path) -> bytes:
    absolute = path.expanduser().absolute()
    before = absolute.stat()
    _require(stat.S_ISREG(before.st_mode), "Mirror engine source must be a regular file")
    raw = absolute.read_bytes()
    after = absolute.stat()
    _require(
        (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns)
        == (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns),
        "Mirror engine source changed during identity read",
    )
    return raw


def mirror_engine_source_digest(path: Path | str) -> str:
    """Return the byte identity used in every Mirror signal packet."""

    return _DIGEST_PREFIX + hashlib.sha256(_stable_source(Path(path))).hexdigest()


def _basis_points(value: object, field: str) -> int:
    _require(type(value) in (int, float), f"Mirror metric {field} must be numeric")
    scaled = (Decimal(str(value)) * Decimal(10_000)).quantize(Decimal("1"), rounding=ROUND_HALF_EVEN)
    integer = int(scaled)
    _require(-40_000 <= integer <= 40_000, f"Mirror metric {field} is outside the dossier range")
    return integer


def _normalize_profile(value: object) -> object:
    """Remove floats from an engine profile before canonical identity is computed."""

    if value is None or type(value) in (bool, str, int):
        return value
    if type(value) is float:
        return {"millionths": int((Decimal(str(value)) * Decimal(1_000_000)).quantize(Decimal("1"), rounding=ROUND_HALF_EVEN))}
    if type(value) is list:
        return [_normalize_profile(item) for item in value]
    if type(value) is dict:
        return {str(key): _normalize_profile(item) for key, item in sorted(value.items())}
    raise MirrorEngineError(f"Mirror baseline contains unsupported {type(value).__name__}")


def _question_events(observations: Sequence[Mapping[str, object]]) -> list[dict[str, object]]:
    events: list[dict[str, object]] = []
    previous_length = 0
    for index, observation in enumerate(observations):
        question = observation.get("question_text")
        answer = observation.get("answer_text")
        _require(type(question) is str and bool(question), f"observation {index} has no exact question text")
        _require(type(answer) is str and bool(answer), f"observation {index} has no verbatim answer")
        for role, text in (("assistant", question), ("user", answer)):
            delta = 0.0 if previous_length == 0 else (len(text) - previous_length) / max(previous_length, 1)
            events.append({
                "text": text,
                "content": text,
                "role": role,
                "delta": delta,
                "index": len(events),
                "metadata": {"room": observation.get("room")},
            })
            previous_length = len(text)
    return events


@dataclass(frozen=True, slots=True)
class MirrorEngineAdapter:
    identity_digest: str
    engine_version: str
    _baseline: Callable[[list[dict[str, object]]], dict]
    _features: Callable[[list[dict[str, object]], dict], dict]

    def signal_packet(
        self,
        observations: Sequence[Mapping[str, object]],
        *,
        lane: str = "FULL_DYAD",
    ) -> dict[str, object]:
        """Run the exact engine source and encode its read as a typed inference packet."""

        _require(len(observations) == 7, "Mirror signal requires the complete seven-room observation sequence")
        events = _question_events(observations)
        if lane == "HUMAN_ANSWERS":
            selected = [event for event in events if event["role"] == "user"]
        elif lane == "AI_RESPONSES":
            selected = [event for event in events if event["role"] == "assistant"]
        elif lane == "FULL_DYAD":
            selected = events
        else:
            raise MirrorEngineError("Mirror signal lane is outside the contract")

        warmup = selected[: min(6, len(selected))]
        baseline = self._baseline(warmup)
        _require(type(baseline) is dict, "Mirror engine baseline must be an object")
        features = self._features(selected, baseline)
        _require(type(features) is dict, "Mirror engine features must be an object")
        metrics: dict[str, int] = {}
        labels: dict[str, str] = {}
        for key, value in features.items():
            if key in _SCORE_FIELDS and type(value) in (int, float):
                metrics[key] = _basis_points(value, key)
            elif type(value) is bool:
                labels[key] = "true" if value else "false"
            elif type(value) in (str, int):
                labels[key] = str(value)
        _require(bool(metrics), "Mirror engine emitted no recognized score fields")
        normalized_profile = {
            "scale": 1_000_000,
            "profile": _normalize_profile(baseline),
        }
        baseline_digest = contract_digest("chimera_foundry.mirror_baseline_profile/v1", normalized_profile)
        refs = [observation.get("observation_id") for observation in observations]
        _require(all(type(item) is str for item in refs), "Mirror observations are missing content identities")
        return build_mirror_signal_packet(
            lane=lane,
            engine_identity_digest=self.identity_digest,
            engine_version=self.engine_version,
            baseline_profile_digest=baseline_digest,
            evidence_refs=refs,
            metrics_bp=metrics,
            labels=labels,
        )


def load_mirror_engine(
    path: Path | str,
    *,
    expected_digest: str,
    engine_version: str,
) -> MirrorEngineAdapter:
    """Load only an exact pinned Mirror source; never substitute a stub."""

    source_path = Path(path).expanduser().absolute()
    raw = _stable_source(source_path)
    observed = _DIGEST_PREFIX + hashlib.sha256(raw).hexdigest()
    _require(observed == expected_digest, "Mirror engine source digest does not match the pinned identity")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise MirrorEngineError("Mirror engine source is not UTF-8") from exc
    namespace: dict[str, object] = {
        "__name__": "_chimera_foundry_pinned_mirror_engine",
        "__file__": str(source_path),
        "__builtins__": __builtins__,
    }
    try:
        exec(compile(text, str(source_path), "exec"), namespace)
    except Exception as exc:
        raise MirrorEngineError(f"Mirror engine source could not load: {exc}") from exc
    baseline = namespace.get("build_baseline_profile")
    features = namespace.get("compute_mirror_features")
    _require(callable(baseline), "Mirror engine lacks build_baseline_profile")
    _require(callable(features), "Mirror engine lacks compute_mirror_features")
    return MirrorEngineAdapter(
        identity_digest=observed,
        engine_version=str(engine_version),
        _baseline=baseline,
        _features=features,
    )


__all__ = [
    "MirrorEngineAdapter",
    "MirrorEngineError",
    "load_mirror_engine",
    "mirror_engine_source_digest",
]
