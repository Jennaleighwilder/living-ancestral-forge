"""Canonical JSON identity for Chimera Foundry public contracts."""

from __future__ import annotations

import hashlib
import json
import re
from typing import NoReturn


_CONTRACT_DOMAIN = b"chimera-foundry-contract-v1\0"
_KEY = re.compile(r"^[a-z][a-z0-9_]*$")
_MIN_SAFE_INTEGER = -9_007_199_254_740_991
_MAX_SAFE_INTEGER = 9_007_199_254_740_991


class ContractCanonicalizationError(ValueError):
    """A value cannot have one unambiguous Chimera Foundry wire identity."""


def _fail(message: str) -> NoReturn:
    raise ContractCanonicalizationError(message)


def _reject_constant(token: str) -> NoReturn:
    _fail(f"non-finite JSON number is forbidden: {token}")


def _reject_float(token: str) -> NoReturn:
    _fail(f"floating-point JSON number is forbidden: {token}")


def _strict_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            _fail(f"duplicate object key: {key}")
        result[key] = value
    return result


def _path_child(path: str, component: str | int) -> str:
    escaped = str(component).replace("~", "~0").replace("/", "~1")
    return f"{path}/{escaped}"


def _validate(value: object, path: str = "$") -> None:
    value_type = type(value)
    if value is None or value_type is bool or value_type is str:
        if value_type is str:
            try:
                value.encode("utf-8")
            except UnicodeEncodeError as exc:
                _fail(f"string at {path} is not valid UTF-8: {exc}")
        return
    if value_type is int:
        if not _MIN_SAFE_INTEGER <= value <= _MAX_SAFE_INTEGER:
            _fail(f"integer at {path} is outside the interoperable JSON range")
        return
    if value_type is float:
        _fail(f"floating-point value at {path} is forbidden")
    if value_type is list:
        for index, item in enumerate(value):
            _validate(item, _path_child(path, index))
        return
    if value_type is dict:
        for key, item in value.items():
            if type(key) is not str or _KEY.fullmatch(key) is None:
                _fail(f"object key at {path} is not an ASCII snake-case identifier")
            _validate(item, _path_child(path, key))
        return
    _fail(f"value at {path} has forbidden type {value_type.__name__}")


def strict_json_loads(raw: bytes | str) -> object:
    """Decode canonical-profile JSON while rejecting ambiguous representations."""

    if type(raw) is bytes:
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise ContractCanonicalizationError("JSON input is not valid UTF-8") from exc
    elif type(raw) is str:
        text = raw
    else:
        _fail("JSON input must be exact bytes or str")

    try:
        value = json.loads(
            text,
            object_pairs_hook=_strict_object,
            parse_constant=_reject_constant,
            parse_float=_reject_float,
        )
    except ContractCanonicalizationError:
        raise
    except (json.JSONDecodeError, UnicodeError, ValueError) as exc:
        raise ContractCanonicalizationError(f"invalid JSON: {exc}") from exc
    _validate(value)
    return value


def canonical_json_bytes(value: object) -> bytes:
    """Encode a value as the one accepted Chimera Foundry JSON byte sequence."""

    _validate(value)
    try:
        return json.dumps(
            value,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
        ).encode("utf-8")
    except (TypeError, ValueError, UnicodeError) as exc:  # Defensive after validation.
        raise ContractCanonicalizationError(f"could not encode canonical JSON: {exc}") from exc


def contract_digest(kind: str, value: object) -> str:
    """Return the domain-separated content address of a canonical contract value."""

    if type(kind) is not str or not kind or "\0" in kind:
        _fail("contract kind must be a nonempty NUL-free ASCII string")
    try:
        kind_bytes = kind.encode("ascii")
    except UnicodeEncodeError as exc:
        raise ContractCanonicalizationError("contract kind must be ASCII") from exc
    payload = _CONTRACT_DOMAIN + kind_bytes + b"\0" + canonical_json_bytes(value)
    return "sha256:" + hashlib.sha256(payload).hexdigest()


__all__ = [
    "ContractCanonicalizationError",
    "canonical_json_bytes",
    "contract_digest",
    "strict_json_loads",
]
