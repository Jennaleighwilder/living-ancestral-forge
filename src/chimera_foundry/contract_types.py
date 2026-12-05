"""Immutable Python reference types for the Chimera Foundry contract spine."""

from __future__ import annotations

import re
from dataclasses import dataclass
from types import MappingProxyType
from typing import ClassVar, Mapping

from .canonical import contract_digest


_DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")
_HEX_DIGEST = re.compile(r"^[0-9a-f]{64}$")
_IDENTIFIER = re.compile(r"^[a-z0-9][a-z0-9._:/-]*$")
_ERROR_CODE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]*$")
_KEY_ID = re.compile(r"^[a-z][a-z0-9._-]*:[a-zA-Z0-9._:/-]+$")
_REPO_PATH = re.compile(
    r"^(?!/)(?![A-Za-z]:)(?!.*\\)(?!.*(?:^|/)\.\.?(?:/|$))(?!.*//)"
    r"[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*$"
)
_MIN_SAFE_INTEGER = -9_007_199_254_740_991
_MAX_SAFE_INTEGER = 9_007_199_254_740_991


class ContractTypeError(ValueError):
    """A decoded mapping is outside the frozen contract type."""


def _mapping(value: object, path: str) -> dict[str, object]:
    if type(value) is not dict:
        raise ContractTypeError(f"{path} must be an object")
    return value


def _exact_keys(value: dict[str, object], keys: tuple[str, ...], path: str) -> None:
    expected = set(keys)
    observed = set(value)
    if observed != expected:
        missing = sorted(expected - observed)
        unknown = sorted(observed - expected)
        raise ContractTypeError(f"{path} fields do not match contract; missing={missing}, unknown={unknown}")


def _string(value: object, path: str) -> str:
    if type(value) is not str or not value.strip():
        raise ContractTypeError(f"{path} must be nonempty text")
    try:
        value.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ContractTypeError(f"{path} must be valid UTF-8 text") from exc
    return value


def _matching_string(value: object, pattern: re.Pattern[str], path: str, label: str) -> str:
    text = _string(value, path)
    if pattern.fullmatch(text) is None:
        raise ContractTypeError(f"{path} must be a valid {label}")
    return text


def _identifier_value(value: object, path: str) -> str:
    return _matching_string(value, _IDENTIFIER, path, "identifier")


def _error_code(value: object, path: str) -> str:
    return _matching_string(value, _ERROR_CODE, path, "error code")


def _digest_value(value: object, path: str) -> str:
    return _matching_string(value, _DIGEST, path, "SHA-256 digest")


def _repo_path(value: object, path: str) -> str:
    return _matching_string(value, _REPO_PATH, path, "repository-relative POSIX path")


def _enum(value: object, allowed: frozenset[str], path: str) -> str:
    text = _string(value, path)
    if text not in allowed:
        raise ContractTypeError(f"{path} contains an unknown enumerated value")
    return text


def _integer(value: object, path: str, minimum: int = _MIN_SAFE_INTEGER) -> int:
    if type(value) is not int or value < minimum or value > _MAX_SAFE_INTEGER:
        raise ContractTypeError(f"{path} must be an interoperable bounded integer")
    return value


def _string_tuple(
    value: object,
    path: str,
    validator,
    *,
    minimum: int = 0,
    unique: bool = False,
) -> tuple[str, ...]:
    if type(value) is not list or len(value) < minimum:
        raise ContractTypeError(f"{path} must be an array with at least {minimum} items")
    result = tuple(validator(item, f"{path}/{index}") for index, item in enumerate(value))
    if unique and len(set(result)) != len(result):
        raise ContractTypeError(f"{path} must not contain duplicate values")
    return result


def _freeze(value: object) -> object:
    if type(value) is dict:
        return MappingProxyType({key: _freeze(item) for key, item in value.items()})
    if type(value) is list:
        return tuple(_freeze(item) for item in value)
    return value


def _thaw(value: object) -> object:
    if isinstance(value, Mapping):
        return {key: _thaw(item) for key, item in value.items()}
    if type(value) is tuple:
        return [_thaw(item) for item in value]
    return value


def _source_binding(value: object, path: str) -> Mapping[str, object]:
    data = _mapping(value, path)
    _exact_keys(data, ("authority", "path", "commit", "tree_digest", "entrypoint_digest"), path)
    _enum(data["authority"], frozenset({"repository", "archive"}), f"{path}/authority")
    _repo_path(data["path"], f"{path}/path")
    commit = data["commit"]
    if commit is not None and (
        type(commit) is not str or re.fullmatch(r"[0-9a-f]{40,64}", commit) is None
    ):
        raise ContractTypeError(f"{path}/commit must be null or an exact commit digest")
    _digest_value(data["tree_digest"], f"{path}/tree_digest")
    _digest_value(data["entrypoint_digest"], f"{path}/entrypoint_digest")
    return _freeze(data)  # type: ignore[return-value]


def _runtime_binding(value: object, path: str) -> Mapping[str, object]:
    data = _mapping(value, path)
    _exact_keys(
        data,
        ("kind", "identity_digest", "interpreter_or_abi", "container_image_digest", "entrypoint", "platform"),
        path,
    )
    _enum(
        data["kind"],
        frozenset({"python", "native", "maude", "node", "browser", "wasm", "process"}),
        f"{path}/kind",
    )
    _digest_value(data["identity_digest"], f"{path}/identity_digest")
    _string(data["interpreter_or_abi"], f"{path}/interpreter_or_abi")
    if data["container_image_digest"] is not None:
        _digest_value(data["container_image_digest"], f"{path}/container_image_digest")
    _string(data["entrypoint"], f"{path}/entrypoint")
    platform = _mapping(data["platform"], f"{path}/platform")
    _exact_keys(platform, ("os", "arch"), f"{path}/platform")
    _enum(platform["os"], frozenset({"darwin", "linux", "windows", "browser", "portable"}), f"{path}/platform/os")
    _enum(platform["arch"], frozenset({"arm64", "x86_64", "wasm32", "javascript", "portable"}), f"{path}/platform/arch")
    return _freeze(data)  # type: ignore[return-value]


def _schema_pair(value: object, path: str, *, wrapped: bool = False) -> Mapping[str, object]:
    keys = ("input_digest", "output_digest")
    if wrapped:
        keys += ("wrapped_input_digest", "wrapped_output_digest")
    data = _mapping(value, path)
    _exact_keys(data, keys, path)
    for key in keys:
        _digest_value(data[key], f"{path}/{key}")
    return _freeze(data)  # type: ignore[return-value]


def _claim_scope(value: object, path: str) -> Mapping[str, tuple[str, ...]]:
    data = _mapping(value, path)
    _exact_keys(data, ("permitted", "forbidden"), path)
    permitted = _string_tuple(data["permitted"], f"{path}/permitted", _identifier_value, minimum=1, unique=True)
    forbidden = _string_tuple(data["forbidden"], f"{path}/forbidden", _identifier_value, minimum=1, unique=True)
    return MappingProxyType({"permitted": permitted, "forbidden": forbidden})


@dataclass(frozen=True, slots=True)
class SignatureV1:
    algorithm: str
    key_id: str
    value: str

    @classmethod
    def from_mapping(cls, value: object) -> "SignatureV1":
        data = _mapping(value, "signature")
        _exact_keys(data, ("algorithm", "key_id", "value"), "signature")
        algorithm = _enum(data["algorithm"], frozenset({"hmac-sha256"}), "signature/algorithm")
        key_id = _matching_string(data["key_id"], _KEY_ID, "signature/key_id", "key identifier")
        signature_value = _matching_string(data["value"], _HEX_DIGEST, "signature/value", "HMAC-SHA256 value")
        return cls(algorithm, key_id, signature_value)

    def to_mapping(self) -> dict[str, object]:
        return {"algorithm": self.algorithm, "key_id": self.key_id, "value": self.value}


@dataclass(frozen=True, slots=True)
class ResourceBudgetV1:
    wall_time_ms: int
    cpu_time_ms: int
    memory_bytes: int
    output_bytes: int

    @classmethod
    def from_mapping(cls, value: object) -> "ResourceBudgetV1":
        data = _mapping(value, "resources")
        keys = ("wall_time_ms", "cpu_time_ms", "memory_bytes", "output_bytes")
        _exact_keys(data, keys, "resources")
        return cls(*(_integer(data[key], f"resources/{key}", 1) for key in keys))

    def to_mapping(self) -> dict[str, object]:
        return {
            "wall_time_ms": self.wall_time_ms,
            "cpu_time_ms": self.cpu_time_ms,
            "memory_bytes": self.memory_bytes,
            "output_bytes": self.output_bytes,
        }


@dataclass(frozen=True, slots=True)
class ResourceUsageV1:
    wall_time_ms: int
    cpu_time_ms: int
    peak_memory_bytes: int
    output_bytes: int

    @classmethod
    def from_mapping(cls, value: object) -> "ResourceUsageV1":
        data = _mapping(value, "resource_usage")
        keys = ("wall_time_ms", "cpu_time_ms", "peak_memory_bytes", "output_bytes")
        _exact_keys(data, keys, "resource_usage")
        return cls(*(_integer(data[key], f"resource_usage/{key}", 0) for key in keys))

    def to_mapping(self) -> dict[str, object]:
        return {
            "wall_time_ms": self.wall_time_ms,
            "cpu_time_ms": self.cpu_time_ms,
            "peak_memory_bytes": self.peak_memory_bytes,
            "output_bytes": self.output_bytes,
        }


@dataclass(frozen=True, slots=True)
class PermissionSetV1:
    read_roots: tuple[str, ...]
    write_roots: tuple[str, ...]
    network_mode: str
    network_allowlist: tuple[str, ...]
    subprocess_mode: str
    subprocess_allowlist: tuple[str, ...]

    @classmethod
    def from_mapping(cls, value: object) -> "PermissionSetV1":
        data = _mapping(value, "permissions")
        _exact_keys(data, ("filesystem", "network", "subprocess"), "permissions")
        filesystem = _mapping(data["filesystem"], "permissions/filesystem")
        _exact_keys(filesystem, ("read_roots", "write_roots"), "permissions/filesystem")
        read_roots = _string_tuple(filesystem["read_roots"], "permissions/filesystem/read_roots", _repo_path, minimum=1, unique=True)
        write_roots = _string_tuple(filesystem["write_roots"], "permissions/filesystem/write_roots", _repo_path, minimum=1, unique=True)

        network = _mapping(data["network"], "permissions/network")
        _exact_keys(network, ("mode", "allowlist"), "permissions/network")
        network_mode = _enum(network["mode"], frozenset({"denied", "allowlist"}), "permissions/network/mode")
        network_allowlist = _string_tuple(network["allowlist"], "permissions/network/allowlist", _string, unique=True)
        if (network_mode == "denied" and network_allowlist) or (network_mode == "allowlist" and not network_allowlist):
            raise ContractTypeError("permissions/network mode and allowlist disagree")

        subprocess = _mapping(data["subprocess"], "permissions/subprocess")
        _exact_keys(subprocess, ("mode", "allowlist"), "permissions/subprocess")
        subprocess_mode = _enum(subprocess["mode"], frozenset({"denied", "allowlist"}), "permissions/subprocess/mode")
        subprocess_allowlist = _string_tuple(
            subprocess["allowlist"], "permissions/subprocess/allowlist", _identifier_value, unique=True
        )
        if (subprocess_mode == "denied" and subprocess_allowlist) or (
            subprocess_mode == "allowlist" and not subprocess_allowlist
        ):
            raise ContractTypeError("permissions/subprocess mode and allowlist disagree")
        return cls(
            read_roots,
            write_roots,
            network_mode,
            network_allowlist,
            subprocess_mode,
            subprocess_allowlist,
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "filesystem": {"read_roots": list(self.read_roots), "write_roots": list(self.write_roots)},
            "network": {"mode": self.network_mode, "allowlist": list(self.network_allowlist)},
            "subprocess": {"mode": self.subprocess_mode, "allowlist": list(self.subprocess_allowlist)},
        }


@dataclass(frozen=True, slots=True)
class ArtifactRefV1:
    path: str
    digest: str

    @classmethod
    def from_mapping(cls, value: object, path: str = "artifact") -> "ArtifactRefV1":
        data = _mapping(value, path)
        _exact_keys(data, ("path", "digest"), path)
        return cls(_repo_path(data["path"], f"{path}/path"), _digest_value(data["digest"], f"{path}/digest"))

    def to_mapping(self) -> dict[str, object]:
        return {"path": self.path, "digest": self.digest}


class _Digestible:
    KIND: ClassVar[str]

    @property
    def digest(self) -> str:
        return contract_digest(self.KIND, self.to_mapping())  # type: ignore[attr-defined]


@dataclass(frozen=True, slots=True)
class OrganManifestV1(_Digestible):
    KIND: ClassVar[str] = "chimera_foundry.organ_manifest/v2"
    organ_id: str
    version: str
    kingdom: str
    status: str
    source: Mapping[str, object]
    runtime: Mapping[str, object]
    schemas: Mapping[str, object]
    permissions: PermissionSetV1
    resources: ResourceBudgetV1
    verification: Mapping[str, object]
    claims: Mapping[str, tuple[str, ...]]
    receipts: Mapping[str, object]

    @classmethod
    def from_mapping(cls, value: object) -> "OrganManifestV1":
        data = _mapping(value, "organ")
        keys = ("schema", "organ_id", "version", "kingdom", "status", "source", "runtime", "schemas", "permissions", "resources", "verification", "claims", "receipts")
        _exact_keys(data, keys, "organ")
        if data["schema"] != cls.KIND:
            raise ContractTypeError("organ/schema does not match contract")
        verification = _mapping(data["verification"], "organ/verification")
        _exact_keys(verification, ("public_verifier_digest", "destructive_control_digests", "hidden_fixture_commitment", "determinism"), "organ/verification")
        _digest_value(verification["public_verifier_digest"], "organ/verification/public_verifier_digest")
        _string_tuple(verification["destructive_control_digests"], "organ/verification/destructive_control_digests", _digest_value, minimum=1, unique=True)
        if verification["hidden_fixture_commitment"] is not None:
            _digest_value(verification["hidden_fixture_commitment"], "organ/verification/hidden_fixture_commitment")
        _enum(verification["determinism"], frozenset({"deterministic", "seeded", "observational"}), "organ/verification/determinism")

        receipts = _mapping(data["receipts"], "organ/receipts")
        _exact_keys(receipts, ("source_receipt_digests", "test_receipt_digests", "limitations"), "organ/receipts")
        _string_tuple(receipts["source_receipt_digests"], "organ/receipts/source_receipt_digests", _digest_value, minimum=1, unique=True)
        _string_tuple(receipts["test_receipt_digests"], "organ/receipts/test_receipt_digests", _digest_value, minimum=1, unique=True)
        _string_tuple(receipts["limitations"], "organ/receipts/limitations", _string, minimum=1, unique=True)
        return cls(
            _identifier_value(data["organ_id"], "organ/organ_id"),
            _string(data["version"], "organ/version"),
            _identifier_value(data["kingdom"], "organ/kingdom"),
            _enum(data["status"], frozenset({"verified", "partial", "quarantined", "exploratory"}), "organ/status"),
            _source_binding(data["source"], "organ/source"),
            _runtime_binding(data["runtime"], "organ/runtime"),
            _schema_pair(data["schemas"], "organ/schemas"),
            PermissionSetV1.from_mapping(data["permissions"]),
            ResourceBudgetV1.from_mapping(data["resources"]),
            _freeze(verification),  # type: ignore[arg-type]
            _claim_scope(data["claims"], "organ/claims"),
            _freeze(receipts),  # type: ignore[arg-type]
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "schema": self.KIND,
            "organ_id": self.organ_id,
            "version": self.version,
            "kingdom": self.kingdom,
            "status": self.status,
            "source": _thaw(self.source),
            "runtime": _thaw(self.runtime),
            "schemas": _thaw(self.schemas),
            "permissions": self.permissions.to_mapping(),
            "resources": self.resources.to_mapping(),
            "verification": _thaw(self.verification),
            "claims": _thaw(self.claims),
            "receipts": _thaw(self.receipts),
        }


@dataclass(frozen=True, slots=True)
class AdapterManifestV1(_Digestible):
    KIND: ClassVar[str] = "chimera_foundry.adapter_manifest/v1"
    adapter_id: str
    version: str
    status: str
    source: Mapping[str, object]
    runtime: Mapping[str, object]
    wrapped_organ_digest: str
    schemas: Mapping[str, object]
    permissions: PermissionSetV1
    losses: tuple[str, ...]
    coercions: tuple[str, ...]
    error_map: tuple[Mapping[str, str], ...]
    round_trip_fixture_digests: tuple[str, ...]
    claims: Mapping[str, tuple[str, ...]]
    wrapped_claim_digest: str

    @classmethod
    def from_mapping(cls, value: object) -> "AdapterManifestV1":
        data = _mapping(value, "adapter")
        keys = ("schema", "adapter_id", "version", "status", "source", "runtime", "wrapped_organ_digest", "schemas", "permissions", "losses", "coercions", "error_map", "round_trip_fixture_digests", "claims", "wrapped_claim_digest")
        _exact_keys(data, keys, "adapter")
        if data["schema"] != cls.KIND:
            raise ContractTypeError("adapter/schema does not match contract")
        source = _mapping(data["source"], "adapter/source")
        _exact_keys(source, ("path", "source_digest", "binary_digest"), "adapter/source")
        _repo_path(source["path"], "adapter/source/path")
        _digest_value(source["source_digest"], "adapter/source/source_digest")
        _digest_value(source["binary_digest"], "adapter/source/binary_digest")
        raw_errors = data["error_map"]
        if type(raw_errors) is not list or not raw_errors:
            raise ContractTypeError("adapter/error_map must be a nonempty array")
        error_map: list[Mapping[str, str]] = []
        for index, raw_error in enumerate(raw_errors):
            error = _mapping(raw_error, f"adapter/error_map/{index}")
            _exact_keys(error, ("source_code", "target_code"), f"adapter/error_map/{index}")
            error_map.append(
                MappingProxyType(
                    {
                        "source_code": _error_code(error["source_code"], f"adapter/error_map/{index}/source_code"),
                        "target_code": _error_code(error["target_code"], f"adapter/error_map/{index}/target_code"),
                    }
                )
            )
        return cls(
            _identifier_value(data["adapter_id"], "adapter/adapter_id"),
            _string(data["version"], "adapter/version"),
            _enum(data["status"], frozenset({"verified", "partial", "quarantined", "exploratory"}), "adapter/status"),
            _freeze(source),  # type: ignore[arg-type]
            _runtime_binding(data["runtime"], "adapter/runtime"),
            _digest_value(data["wrapped_organ_digest"], "adapter/wrapped_organ_digest"),
            _schema_pair(data["schemas"], "adapter/schemas", wrapped=True),
            PermissionSetV1.from_mapping(data["permissions"]),
            _string_tuple(data["losses"], "adapter/losses", _string),
            _string_tuple(data["coercions"], "adapter/coercions", _string),
            tuple(error_map),
            _string_tuple(data["round_trip_fixture_digests"], "adapter/round_trip_fixture_digests", _digest_value, minimum=1, unique=True),
            _claim_scope(data["claims"], "adapter/claims"),
            _digest_value(data["wrapped_claim_digest"], "adapter/wrapped_claim_digest"),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "schema": self.KIND,
            "adapter_id": self.adapter_id,
            "version": self.version,
            "status": self.status,
            "source": _thaw(self.source),
            "runtime": _thaw(self.runtime),
            "wrapped_organ_digest": self.wrapped_organ_digest,
            "schemas": _thaw(self.schemas),
            "permissions": self.permissions.to_mapping(),
            "losses": list(self.losses),
            "coercions": list(self.coercions),
            "error_map": [_thaw(item) for item in self.error_map],
            "round_trip_fixture_digests": list(self.round_trip_fixture_digests),
            "claims": _thaw(self.claims),
            "wrapped_claim_digest": self.wrapped_claim_digest,
        }


@dataclass(frozen=True, slots=True)
class ExecutionEnvelopeV1(_Digestible):
    KIND: ClassVar[str] = "chimera_foundry.execution_envelope/v1"
    envelope_id: str
    run_id: str
    request_digest: str
    intercom_message_digest: str
    organ_manifest_digest: str
    adapter_manifest_digest: str | None
    input_artifacts: tuple[ArtifactRefV1, ...]
    output_root: str
    seed: int | None
    capability: str
    permissions: PermissionSetV1
    resources: ResourceBudgetV1
    stop_rule: str
    output_schema_digest: str
    verifier_digest: str
    upstream_event_chain_head: str
    signature: SignatureV1

    @classmethod
    def from_mapping(cls, value: object) -> "ExecutionEnvelopeV1":
        data = _mapping(value, "envelope")
        keys = ("schema", "envelope_id", "run_id", "request_digest", "intercom_message_digest", "organ_manifest_digest", "adapter_manifest_digest", "input_artifacts", "output_root", "seed", "capability", "permissions", "resources", "stop_rule", "output_schema_digest", "verifier_digest", "upstream_event_chain_head", "signature")
        _exact_keys(data, keys, "envelope")
        if data["schema"] != cls.KIND:
            raise ContractTypeError("envelope/schema does not match contract")
        raw_artifacts = data["input_artifacts"]
        if type(raw_artifacts) is not list or not raw_artifacts:
            raise ContractTypeError("envelope/input_artifacts must be a nonempty array")
        artifacts = tuple(
            ArtifactRefV1.from_mapping(item, f"envelope/input_artifacts/{index}")
            for index, item in enumerate(raw_artifacts)
        )
        adapter_digest = data["adapter_manifest_digest"]
        if adapter_digest is not None:
            adapter_digest = _digest_value(adapter_digest, "envelope/adapter_manifest_digest")
        seed = data["seed"]
        if seed is not None:
            seed = _integer(seed, "envelope/seed", 0)
        return cls(
            _identifier_value(data["envelope_id"], "envelope/envelope_id"),
            _digest_value(data["run_id"], "envelope/run_id"),
            _digest_value(data["request_digest"], "envelope/request_digest"),
            _digest_value(data["intercom_message_digest"], "envelope/intercom_message_digest"),
            _digest_value(data["organ_manifest_digest"], "envelope/organ_manifest_digest"),
            adapter_digest,
            artifacts,
            _repo_path(data["output_root"], "envelope/output_root"),
            seed,
            _enum(data["capability"], frozenset({"inspect", "execute", "verify"}), "envelope/capability"),
            PermissionSetV1.from_mapping(data["permissions"]),
            ResourceBudgetV1.from_mapping(data["resources"]),
            _string(data["stop_rule"], "envelope/stop_rule"),
            _digest_value(data["output_schema_digest"], "envelope/output_schema_digest"),
            _digest_value(data["verifier_digest"], "envelope/verifier_digest"),
            _digest_value(data["upstream_event_chain_head"], "envelope/upstream_event_chain_head"),
            SignatureV1.from_mapping(data["signature"]),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            **self.unsigned_mapping(),
            "signature": self.signature.to_mapping(),
        }

    def unsigned_mapping(self) -> dict[str, object]:
        return {
            "schema": self.KIND,
            "envelope_id": self.envelope_id,
            "run_id": self.run_id,
            "request_digest": self.request_digest,
            "intercom_message_digest": self.intercom_message_digest,
            "organ_manifest_digest": self.organ_manifest_digest,
            "adapter_manifest_digest": self.adapter_manifest_digest,
            "input_artifacts": [item.to_mapping() for item in self.input_artifacts],
            "output_root": self.output_root,
            "seed": self.seed,
            "capability": self.capability,
            "permissions": self.permissions.to_mapping(),
            "resources": self.resources.to_mapping(),
            "stop_rule": self.stop_rule,
            "output_schema_digest": self.output_schema_digest,
            "verifier_digest": self.verifier_digest,
            "upstream_event_chain_head": self.upstream_event_chain_head,
        }


@dataclass(frozen=True, slots=True)
class ExecutionReceiptV1(_Digestible):
    KIND: ClassVar[str] = "chimera_foundry.execution_receipt/v1"
    receipt_id: str
    envelope_digest: str
    organ_manifest_digest: str
    output_schema_digest: str
    exit_class: str
    resource_usage: ResourceUsageV1
    stdout_digest: str
    stderr_digest: str
    output_artifacts: tuple[ArtifactRefV1, ...]
    verifier_digest: str
    verifier_result: str
    limitations: tuple[str, ...]
    upstream_event_chain_head: str
    next_event_chain_head: str
    signature: SignatureV1

    @classmethod
    def from_mapping(cls, value: object) -> "ExecutionReceiptV1":
        data = _mapping(value, "receipt")
        keys = ("schema", "receipt_id", "envelope_digest", "organ_manifest_digest", "output_schema_digest", "exit_class", "resource_usage", "stdout_digest", "stderr_digest", "output_artifacts", "verifier_digest", "verifier_result", "limitations", "upstream_event_chain_head", "next_event_chain_head", "signature")
        _exact_keys(data, keys, "receipt")
        if data["schema"] != cls.KIND:
            raise ContractTypeError("receipt/schema does not match contract")
        raw_artifacts = data["output_artifacts"]
        if type(raw_artifacts) is not list:
            raise ContractTypeError("receipt/output_artifacts must be an array")
        artifacts = tuple(
            ArtifactRefV1.from_mapping(item, f"receipt/output_artifacts/{index}")
            for index, item in enumerate(raw_artifacts)
        )
        return cls(
            _identifier_value(data["receipt_id"], "receipt/receipt_id"),
            _digest_value(data["envelope_digest"], "receipt/envelope_digest"),
            _digest_value(data["organ_manifest_digest"], "receipt/organ_manifest_digest"),
            _digest_value(data["output_schema_digest"], "receipt/output_schema_digest"),
            _enum(data["exit_class"], frozenset({"success", "controlled_failure", "resource_exhausted", "worker_error", "verifier_rejected"}), "receipt/exit_class"),
            ResourceUsageV1.from_mapping(data["resource_usage"]),
            _digest_value(data["stdout_digest"], "receipt/stdout_digest"),
            _digest_value(data["stderr_digest"], "receipt/stderr_digest"),
            artifacts,
            _digest_value(data["verifier_digest"], "receipt/verifier_digest"),
            _enum(data["verifier_result"], frozenset({"verified", "rejected", "inconclusive"}), "receipt/verifier_result"),
            _string_tuple(data["limitations"], "receipt/limitations", _string, minimum=1, unique=True),
            _digest_value(data["upstream_event_chain_head"], "receipt/upstream_event_chain_head"),
            _digest_value(data["next_event_chain_head"], "receipt/next_event_chain_head"),
            SignatureV1.from_mapping(data["signature"]),
        )

    def to_mapping(self) -> dict[str, object]:
        return {**self.unsigned_mapping(), "signature": self.signature.to_mapping()}

    def unsigned_mapping(self) -> dict[str, object]:
        return {
            "schema": self.KIND,
            "receipt_id": self.receipt_id,
            "envelope_digest": self.envelope_digest,
            "organ_manifest_digest": self.organ_manifest_digest,
            "output_schema_digest": self.output_schema_digest,
            "exit_class": self.exit_class,
            "resource_usage": self.resource_usage.to_mapping(),
            "stdout_digest": self.stdout_digest,
            "stderr_digest": self.stderr_digest,
            "output_artifacts": [item.to_mapping() for item in self.output_artifacts],
            "verifier_digest": self.verifier_digest,
            "verifier_result": self.verifier_result,
            "limitations": list(self.limitations),
            "upstream_event_chain_head": self.upstream_event_chain_head,
            "next_event_chain_head": self.next_event_chain_head,
        }


@dataclass(frozen=True, slots=True)
class ClaimRecordV1(_Digestible):
    KIND: ClassVar[str] = "chimera_foundry.claim_record/v1"
    claim_id: str
    statement: str
    scope: str
    result: str
    evidence_digests: tuple[str, ...]
    execution_receipt_digest: str
    permitted_claim_id: str
    limitations: tuple[str, ...]

    @classmethod
    def from_mapping(cls, value: object) -> "ClaimRecordV1":
        data = _mapping(value, "claim")
        keys = ("schema", "claim_id", "statement", "scope", "result", "evidence_digests", "execution_receipt_digest", "permitted_claim_id", "limitations")
        _exact_keys(data, keys, "claim")
        if data["schema"] != cls.KIND:
            raise ContractTypeError("claim/schema does not match contract")
        return cls(
            _identifier_value(data["claim_id"], "claim/claim_id"),
            _string(data["statement"], "claim/statement"),
            _string(data["scope"], "claim/scope"),
            _enum(data["result"], frozenset({"supported", "refuted", "inconclusive"}), "claim/result"),
            _string_tuple(data["evidence_digests"], "claim/evidence_digests", _digest_value, minimum=1, unique=True),
            _digest_value(data["execution_receipt_digest"], "claim/execution_receipt_digest"),
            _identifier_value(data["permitted_claim_id"], "claim/permitted_claim_id"),
            _string_tuple(data["limitations"], "claim/limitations", _string, minimum=1, unique=True),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "schema": self.KIND,
            "claim_id": self.claim_id,
            "statement": self.statement,
            "scope": self.scope,
            "result": self.result,
            "evidence_digests": list(self.evidence_digests),
            "execution_receipt_digest": self.execution_receipt_digest,
            "permitted_claim_id": self.permitted_claim_id,
            "limitations": list(self.limitations),
        }


__all__ = [
    "AdapterManifestV1",
    "ArtifactRefV1",
    "ClaimRecordV1",
    "ContractTypeError",
    "ExecutionEnvelopeV1",
    "ExecutionReceiptV1",
    "OrganManifestV1",
    "PermissionSetV1",
    "ResourceBudgetV1",
    "ResourceUsageV1",
    "SignatureV1",
]
