from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from importlib import resources

from .evaluation import EvaluationCase
from .run_contracts import canonical_json_bytes


_REGISTRATION_RESOURCE = "resources/launch-study-v1.json"


def registered_study_bytes() -> bytes:
    raw = resources.files(__package__).joinpath(_REGISTRATION_RESOURCE).read_bytes()
    study = json.loads(raw)
    if raw != canonical_json_bytes(study) + b"\n":
        raise ValueError("installed launch-study registration is not canonical JSON")
    return raw


def registered_study() -> dict:
    return json.loads(registered_study_bytes())


def registered_seed_33_salt() -> bytes:
    study = registered_study()
    return bytes.fromhex(study["fixture_sets"]["seed_33_commitment_salt_hex"])


def study_salt(seed: int) -> bytes:
    if seed == 33:
        return registered_seed_33_salt()
    return hashlib.sha256(b"forge-phase-a-local-study-salt-v1\0" + seed.to_bytes(4, "big")).digest()


@dataclass(frozen=True)
class HeldOutCommitmentV1:
    commitment_sha256: str


def _commit_fixtures(fixtures: list[dict], salt: bytes) -> HeldOutCommitmentV1:
    if not isinstance(salt, bytes) or len(salt) != 32:
        raise ValueError("held-out salt must be 32 bytes")
    payload = b"forge-heldout-v1\0" + salt + b"\0" + canonical_json_bytes(fixtures)
    return HeldOutCommitmentV1(hashlib.sha256(payload).hexdigest())


def commit_heldout(pack: Sequence[EvaluationCase], salt: bytes) -> HeldOutCommitmentV1:
    return _commit_fixtures([asdict(case) for case in pack], salt)


def disclose_heldout(
    commitment: HeldOutCommitmentV1, pack: Sequence[EvaluationCase], salt: bytes
) -> dict[str, object]:
    """Return the sealed artifact's disclosure only if it opens the commitment."""
    fixtures = [asdict(case) for case in pack]
    if _commit_fixtures(fixtures, salt) != commitment:
        raise ValueError("held-out disclosure does not match commitment")
    return {
        "commitment_sha256": commitment.commitment_sha256,
        "fixtures": fixtures,
        "salt_hex": salt.hex(),
    }
