from __future__ import annotations

import argparse
import hashlib
import json
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from .operators import MutationFamily
from .run_contracts import canonical_json_bytes


# Each map describes required V1 fields. A list describes each row of a nonempty array.
_TRIAL = {
    "child_id": str,
    "lineage_sha256": str,
    "mutation_family": str,
    "status": str,
    "public_passed": bool,
    "hidden_access_count": int,
    "hidden_passed": (bool, type(None)),
    "rollback_restored": bool,
    "receipt_hash": str,
}
_CASE_SETS = {"candidate_set_sha256": str, "hidden_case_set_sha256": str}
_TASK = {
    **_CASE_SETS,
    "task_id": str,
    "low": (int, float),
    "high": (int, float),
    "public_case_labels": [str],
}
_SEARCH = {
    **_CASE_SETS,
    "strategy": str,
    "trial_count": int,
    "winner_family": (str, type(None)),
    "winner_status": (str, type(None)),
    "trials": [_TRIAL],
}
_V1_REPORT = {
    "schema": "ancestral_program_forge_experiment/v1",
    "seed": int,
    "problem_family": str,
    "training": {**_TASK, **_SEARCH},
    "held_out": _TASK,
    "verified_training_priors": {family.value: int for family in MutationFamily},
    "controls": {arm: _SEARCH for arm in ("fixed", "random", "lineage")},
    "comparison": {
        "fixed_trials": int,
        "random_trials": int,
        "lineage_trials": int,
        "lineage_beats_fixed": bool,
        "verified_prior_for_winner": int,
    },
    "receipt_chain": {"valid": bool, "entries": int, "head_hash": str},
}


@dataclass(frozen=True)
class ParityResult:
    passed: bool
    reference_sha256: str
    candidate_sha256: str
    difference_paths: tuple[str, ...]


def _unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    value = {}
    for key, child in pairs:
        if key in value:
            raise ValueError("duplicate JSON key")
        value[key] = child
    return value


def _field_path(path: str, key: str) -> str:
    return path + (f".{key}" if key.isidentifier() else f"[{json.dumps(key)}]")


def _invalid_shape_paths(value: object, shape: object, path: str = "$") -> Iterator[str]:
    if isinstance(shape, dict):
        if not isinstance(value, dict):
            yield path
            return
        for key in sorted(shape.keys() | value.keys()):
            child = _field_path(path, key)
            if key not in shape or key not in value:
                yield child
                continue
            item = value[key]
            if key == "trials" and isinstance(item, list) and item:
                count = value.get("trial_count")
                if type(count) is int and len(item) != count:
                    yield child
            yield from _invalid_shape_paths(item, shape[key], child)
    elif isinstance(shape, list):
        if not isinstance(value, list) or not value:
            yield path
            return
        for index, item in enumerate(value):
            yield from _invalid_shape_paths(item, shape[0], f"{path}[{index}]")
    elif isinstance(shape, str):
        if value != shape:
            yield path
    elif type(value) not in (shape if isinstance(shape, tuple) else (shape,)):
        yield path


def _difference_paths(left: object, right: object, path: str = "$") -> Iterator[str]:
    if isinstance(left, dict) and isinstance(right, dict):
        for key in sorted(left.keys() | right.keys()):
            child = _field_path(path, key)
            if key in left and key in right:
                yield from _difference_paths(left[key], right[key], child)
            else:
                yield child
    elif isinstance(left, list) and isinstance(right, list):
        for index in range(max(len(left), len(right))):
            child = f"{path}[{index}]"
            if index < len(left) and index < len(right):
                yield from _difference_paths(left[index], right[index], child)
            else:
                yield child
    elif canonical_json_bytes(left) != canonical_json_bytes(right):
        yield path


def compare_v1_reports(reference: Path | str, candidate: Path | str) -> ParityResult:
    """Compare full JSON content and the exact file bytes bound by the V1 manifest."""
    reference_raw = Path(reference).read_bytes()
    candidate_raw = Path(candidate).read_bytes()
    reference_sha = hashlib.sha256(reference_raw).hexdigest()
    candidate_sha = hashlib.sha256(candidate_raw).hexdigest()
    try:
        left = json.loads(reference_raw.decode("utf-8"), object_pairs_hook=_unique_object)
        right = json.loads(candidate_raw.decode("utf-8"), object_pairs_hook=_unique_object)
        semantic_match = canonical_json_bytes(left) == canonical_json_bytes(right)
    except ValueError:
        return ParityResult(False, reference_sha, candidate_sha, ("$",))

    if not semantic_match:
        return ParityResult(False, reference_sha, candidate_sha, tuple(_difference_paths(left, right)))

    # Equal JSON values have the same shape, even if their file formatting differs.
    invalid_paths = tuple(_invalid_shape_paths(left, _V1_REPORT))
    if invalid_paths:
        return ParityResult(False, reference_sha, candidate_sha, invalid_paths)
    identical = reference_raw == candidate_raw and reference_sha == candidate_sha
    return ParityResult(identical, reference_sha, candidate_sha, () if identical else ("$",))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Compare complete V1 experiment reports")
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        result = compare_v1_reports(args.reference, args.candidate)
    except OSError:
        print("PARITY=FAIL")
        print("$")
        return 1
    if result.passed:
        print("PARITY=PASS")
        return 0
    print("PARITY=FAIL")
    for path in result.difference_paths:
        print(path)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
