"""Offline verifier for the sealed Chimera Foundry contract fixture pack."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from .canonical import (
    ContractCanonicalizationError,
    canonical_json_bytes,
    contract_digest,
    strict_json_loads,
)
from .contract_signing import verify_contract_signature
from .contract_types import (
    AdapterManifestV1,
    ClaimRecordV1,
    ContractTypeError,
    ExecutionEnvelopeV1,
    ExecutionReceiptV1,
    OrganManifestV1,
)
from .contract_validation import (
    ContractAuthorityError,
    validate_adapter_claim_scope,
    validate_receipt_against_envelope,
)
from .schema_registry import ContractSchemaError, load_schema


_HEX = re.compile(r"^[0-9a-f]{64}$")
_DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")
_ENTRY_KEYS = (
    "byte_count",
    "contract_digest",
    "expected_error_code",
    "expected_outcome",
    "path",
    "role",
    "sha256",
)
_MODEL_BY_ROLE = {
    "valid_organ": OrganManifestV1,
    "valid_adapter": AdapterManifestV1,
    "valid_envelope": ExecutionEnvelopeV1,
    "valid_receipt": ExecutionReceiptV1,
    "valid_claim": ClaimRecordV1,
}
_INVALID_ROLES = frozenset({"invalid_organ", "invalid_adapter", "invalid_envelope", "invalid_receipt", "invalid_claim"})


@dataclass(frozen=True, slots=True)
class FixtureVerification:
    verified: bool
    valid_passed: int
    invalid_rejected: int
    fixture_root_sha256: str
    errors: tuple[str, ...]

    def to_mapping(self) -> dict[str, object]:
        return {
            "errors": list(self.errors),
            "fixture_root_sha256": self.fixture_root_sha256,
            "invalid_rejected": self.invalid_rejected,
            "valid_passed": self.valid_passed,
            "verified": self.verified,
        }


def _result(
    root_digest: str,
    errors: list[str],
    *,
    valid_passed: int = 0,
    invalid_rejected: int = 0,
) -> FixtureVerification:
    return FixtureVerification(not errors, valid_passed, invalid_rejected, root_digest, tuple(errors))


def _safe_relative_path(value: object) -> str | None:
    if type(value) is not str or not value or "\\" in value:
        return None
    pure = PurePosixPath(value)
    if pure.is_absolute() or any(part in ("", ".", "..") for part in pure.parts):
        return None
    return value


def _manifest_entry(value: object) -> tuple[dict[str, object] | None, str | None]:
    if type(value) is not dict or set(value) != set(_ENTRY_KEYS):
        return None, "invalid_manifest_entry"
    path = _safe_relative_path(value["path"])
    if path is None:
        return None, f"unsafe_manifest_path:{value.get('path')}"
    if type(value["byte_count"]) is not int or value["byte_count"] < 0:
        return None, f"invalid_manifest_entry:{path}"
    if type(value["sha256"]) is not str or _HEX.fullmatch(value["sha256"]) is None:
        return None, f"invalid_manifest_entry:{path}"
    outcome = value["expected_outcome"]
    if outcome not in ("valid", "invalid", "auxiliary"):
        return None, f"invalid_manifest_entry:{path}"
    role = value["role"]
    if type(role) is not str:
        return None, f"invalid_manifest_entry:{path}"
    if outcome == "valid":
        if role not in _MODEL_BY_ROLE or type(value["contract_digest"]) is not str or _DIGEST.fullmatch(value["contract_digest"]) is None:
            return None, f"invalid_manifest_entry:{path}"
        if value["expected_error_code"] is not None:
            return None, f"invalid_manifest_entry:{path}"
    elif outcome == "invalid":
        if role not in _INVALID_ROLES or value["contract_digest"] is not None or type(value["expected_error_code"]) is not str:
            return None, f"invalid_manifest_entry:{path}"
    else:
        if role != "test_signing_key" or value["contract_digest"] is not None or value["expected_error_code"] is not None:
            return None, f"invalid_manifest_entry:{path}"
    return value, None


def _load_test_key(raw: bytes) -> tuple[str, bytes]:
    decoded = strict_json_loads(raw)
    if canonical_json_bytes(decoded) != raw or type(decoded) is not dict:
        raise ValueError("test key is not canonical")
    keys = {"schema", "key_id", "not_secret", "purpose", "secret_hex"}
    if set(decoded) != keys:
        raise ValueError("test key fields do not match")
    if decoded["schema"] != "chimera_foundry.fixture_signing_key/v1":
        raise ValueError("test key schema does not match")
    key_id = decoded["key_id"]
    if type(key_id) is not str or not key_id.startswith("fixture:"):
        raise ValueError("test key ID is outside fixture authority")
    if decoded["not_secret"] is not True:
        raise ValueError("test key must be labeled non-secret")
    if decoded["purpose"] != "deterministic conformance only; never production authority":
        raise ValueError("test key purpose is not bounded")
    secret_hex = decoded["secret_hex"]
    if type(secret_hex) is not str or not secret_hex or len(secret_hex) % 2 or re.fullmatch(r"[0-9a-f]+", secret_hex) is None:
        raise ValueError("test key bytes are malformed")
    return key_id, bytes.fromhex(secret_hex)


def _classify_type_error(error: ContractTypeError) -> str:
    message = str(error)
    if "fields do not match" in message:
        return "unknown_field"
    if "repository-relative POSIX path" in message:
        return "unsafe_path"
    if "SHA-256 digest" in message:
        return "bad_digest"
    return "contract_type_invalid"


def _parse_model(raw: bytes):
    decoded = strict_json_loads(raw)
    if canonical_json_bytes(decoded) != raw:
        raise ContractTypeError("document is not canonical bytes")
    if type(decoded) is not dict:
        raise ContractTypeError("contract root must be an object")
    if "raw_stdout" in decoded or "raw_stderr" in decoded:
        raise RuntimeError("raw_log_injection")
    schema = decoded.get("schema")
    model_type = {
        OrganManifestV1.KIND: OrganManifestV1,
        AdapterManifestV1.KIND: AdapterManifestV1,
        ExecutionEnvelopeV1.KIND: ExecutionEnvelopeV1,
        ExecutionReceiptV1.KIND: ExecutionReceiptV1,
        ClaimRecordV1.KIND: ClaimRecordV1,
    }.get(schema)
    if model_type is None:
        raise ContractTypeError("unknown contract schema")
    return model_type.from_mapping(decoded)


def _invalid_error_code(
    raw: bytes,
    *,
    organ: OrganManifestV1,
    envelope: ExecutionEnvelopeV1,
    key_id: str,
    secret: bytes,
) -> str | None:
    try:
        model = _parse_model(raw)
    except ContractCanonicalizationError as exc:
        return "duplicate_json_key" if "duplicate object key" in str(exc) else "invalid_json"
    except ContractTypeError as exc:
        return _classify_type_error(exc)
    except RuntimeError as exc:
        return str(exc)

    resolver = lambda requested: secret if requested == key_id else None
    if isinstance(model, AdapterManifestV1):
        try:
            validate_adapter_claim_scope(model, organ)
        except ContractAuthorityError as exc:
            if "expands" in str(exc) or "prohibition" in str(exc):
                return "adapter_claim_expansion"
            return "adapter_authority_mismatch"
    elif isinstance(model, ExecutionEnvelopeV1):
        if not verify_contract_signature(model.KIND, model.unsigned_mapping(), model.signature, resolver):
            return "signature_invalid"
    elif isinstance(model, ExecutionReceiptV1):
        if not verify_contract_signature(model.KIND, model.unsigned_mapping(), model.signature, resolver):
            return "signature_invalid"
        try:
            validate_receipt_against_envelope(model, envelope)
        except ContractAuthorityError as exc:
            if "output-schema" in str(exc):
                return "output_schema_mismatch"
            return "receipt_authority_mismatch"
    return None


def verify_fixture_pack(root: Path, repository_root: Path) -> FixtureVerification:
    """Verify every byte, contract, signature, closure edge, and negative vector."""

    errors: list[str] = []
    fixture_root = root.resolve()
    manifest_path = fixture_root / "manifest.json"
    try:
        manifest_raw = manifest_path.read_bytes()
        manifest = strict_json_loads(manifest_raw)
    except (OSError, ContractCanonicalizationError) as exc:
        return _result("", [f"manifest_unavailable_or_invalid:{type(exc).__name__}"])
    if type(manifest) is not dict or set(manifest) != {"schema", "entries", "fixture_root_sha256"}:
        return _result("", ["manifest_fields_invalid"])
    root_digest = manifest.get("fixture_root_sha256")
    if type(root_digest) is not str or _DIGEST.fullmatch(root_digest) is None:
        return _result("", ["fixture_root_digest_invalid"])
    if canonical_json_bytes(manifest) != manifest_raw:
        return _result(root_digest, ["manifest_not_canonical"])
    if manifest["schema"] != "chimera_foundry.fixture_manifest/v1" or type(manifest["entries"]) is not list:
        return _result(root_digest, ["manifest_contract_invalid"])
    payload = {"entries": manifest["entries"], "schema": manifest["schema"]}
    if contract_digest("chimera_foundry.fixture_manifest/v1", payload) != root_digest:
        return _result(root_digest, ["fixture_root_digest_mismatch"])

    entries: list[dict[str, object]] = []
    for raw_entry in manifest["entries"]:
        entry, error = _manifest_entry(raw_entry)
        if error is not None:
            errors.append(error)
        elif entry is not None:
            entries.append(entry)
    paths = [entry["path"] for entry in entries]
    if paths != sorted(paths):
        errors.append("manifest_entries_not_sorted")
    if len(paths) != len(set(paths)):
        errors.append("manifest_paths_not_unique")
    if errors:
        return _result(root_digest, errors)

    declared = {str(path) for path in paths}
    actual = {
        path.relative_to(fixture_root).as_posix()
        for path in fixture_root.rglob("*.json")
        if path.name != "manifest.json"
    }
    if actual != declared:
        errors.append("fixture_inventory_mismatch")

    raw_by_path: dict[str, bytes] = {}
    for entry in entries:
        relative = str(entry["path"])
        candidate = fixture_root / relative
        try:
            if candidate.is_symlink() or not candidate.resolve().is_relative_to(fixture_root):
                errors.append(f"unsafe_manifest_path:{relative}")
                continue
            raw = candidate.read_bytes()
        except OSError:
            errors.append(f"artifact_unavailable:{relative}")
            continue
        if len(raw) != entry["byte_count"]:
            errors.append(f"artifact_byte_count_mismatch:{relative}")
        if hashlib.sha256(raw).hexdigest() != entry["sha256"]:
            errors.append(f"artifact_sha256_mismatch:{relative}")
        if len(raw) == entry["byte_count"] and hashlib.sha256(raw).hexdigest() == entry["sha256"]:
            raw_by_path[relative] = raw
    if errors:
        return _result(root_digest, errors)

    key_entries = [entry for entry in entries if entry["role"] == "test_signing_key"]
    if len(key_entries) != 1:
        return _result(root_digest, ["fixture_key_count_invalid"])
    try:
        key_id, secret = _load_test_key(raw_by_path[str(key_entries[0]["path"])])
    except (ContractCanonicalizationError, ValueError) as exc:
        return _result(root_digest, [f"fixture_key_invalid:{type(exc).__name__}"])

    models: dict[str, object] = {}
    valid_passed = 0
    for entry in entries:
        role = str(entry["role"])
        if role not in _MODEL_BY_ROLE:
            continue
        relative = str(entry["path"])
        try:
            model = _parse_model(raw_by_path[relative])
            if not isinstance(model, _MODEL_BY_ROLE[role]):
                raise ContractTypeError("fixture role and schema disagree")
            load_schema(model.KIND, repository_root)
            if model.digest != entry["contract_digest"]:
                raise ContractTypeError("declared contract digest does not match")
        except (ContractCanonicalizationError, ContractSchemaError, ContractTypeError) as exc:
            errors.append(f"valid_fixture_rejected:{relative}:{type(exc).__name__}")
            continue
        models[role] = model
        valid_passed += 1

    if valid_passed == 5:
        organ = models["valid_organ"]
        adapter = models["valid_adapter"]
        envelope = models["valid_envelope"]
        receipt = models["valid_receipt"]
        claim = models["valid_claim"]
        assert isinstance(organ, OrganManifestV1)
        assert isinstance(adapter, AdapterManifestV1)
        assert isinstance(envelope, ExecutionEnvelopeV1)
        assert isinstance(receipt, ExecutionReceiptV1)
        assert isinstance(claim, ClaimRecordV1)
        resolver = lambda requested: secret if requested == key_id else None
        if not verify_contract_signature(envelope.KIND, envelope.unsigned_mapping(), envelope.signature, resolver):
            errors.append("valid_envelope_signature_invalid")
        if not verify_contract_signature(receipt.KIND, receipt.unsigned_mapping(), receipt.signature, resolver):
            errors.append("valid_receipt_signature_invalid")
        try:
            validate_adapter_claim_scope(adapter, organ)
            validate_receipt_against_envelope(receipt, envelope)
        except ContractAuthorityError as exc:
            errors.append(f"valid_authority_chain_invalid:{type(exc).__name__}")
        if envelope.organ_manifest_digest != organ.digest:
            errors.append("valid_envelope_organ_mismatch")
        if envelope.adapter_manifest_digest != adapter.digest:
            errors.append("valid_envelope_adapter_mismatch")
        if claim.execution_receipt_digest != receipt.digest:
            errors.append("valid_claim_receipt_mismatch")
        if claim.permitted_claim_id not in adapter.claims["permitted"]:
            errors.append("valid_claim_scope_mismatch")

    invalid_rejected = 0
    if "valid_organ" in models and "valid_envelope" in models:
        organ = models["valid_organ"]
        envelope = models["valid_envelope"]
        assert isinstance(organ, OrganManifestV1)
        assert isinstance(envelope, ExecutionEnvelopeV1)
        for entry in entries:
            if entry["expected_outcome"] != "invalid":
                continue
            relative = str(entry["path"])
            observed = _invalid_error_code(
                raw_by_path[relative],
                organ=organ,
                envelope=envelope,
                key_id=key_id,
                secret=secret,
            )
            if observed == entry["expected_error_code"]:
                invalid_rejected += 1
            else:
                errors.append(
                    f"invalid_fixture_error_mismatch:{relative}:expected={entry['expected_error_code']}:observed={observed}"
                )
    return _result(root_digest, errors, valid_passed=valid_passed, invalid_rejected=invalid_rejected)


__all__ = ["FixtureVerification", "verify_fixture_pack"]
