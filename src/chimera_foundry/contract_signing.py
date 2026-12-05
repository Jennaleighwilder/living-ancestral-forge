"""Deterministic fixture signing for Chimera Foundry contracts."""

from __future__ import annotations

import hashlib
import hmac
from collections.abc import Callable

from .canonical import contract_digest
from .contract_types import SignatureV1


def _secret(value: object) -> bytes:
    if type(value) is not bytes or not value:
        raise ValueError("signing secret must be nonempty bytes")
    return value


def sign_contract(kind: str, payload: dict[str, object], key_id: str, secret: bytes) -> SignatureV1:
    """Sign the domain-separated digest of an unsigned canonical contract mapping."""

    secret_bytes = _secret(secret)
    digest = contract_digest(kind, payload)
    value = hmac.new(secret_bytes, digest.encode("ascii"), hashlib.sha256).hexdigest()
    return SignatureV1.from_mapping(
        {"algorithm": "hmac-sha256", "key_id": key_id, "value": value}
    )


def verify_contract_signature(
    kind: str,
    payload: dict[str, object],
    signature: SignatureV1 | dict[str, object],
    key_resolver: Callable[[str], bytes | None],
) -> bool:
    """Fail closed unless the resolver and deterministic HMAC both agree."""

    try:
        parsed = signature if type(signature) is SignatureV1 else SignatureV1.from_mapping(signature)
        if parsed.algorithm != "hmac-sha256":
            return False
        secret = key_resolver(parsed.key_id)
        if secret is None:
            return False
        expected = sign_contract(kind, payload, parsed.key_id, _secret(secret))
        return hmac.compare_digest(parsed.value, expected.value)
    except Exception:
        return False


__all__ = ["sign_contract", "verify_contract_signature"]
