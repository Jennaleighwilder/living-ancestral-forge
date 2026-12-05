"""Cross-contract authority checks that no single schema can establish."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path

from .canonical import ContractCanonicalizationError, contract_digest, strict_json_loads
from .contract_types import (
    AdapterManifestV1,
    ArtifactRefV1,
    ExecutionEnvelopeV1,
    ExecutionReceiptV1,
    OrganManifestV1,
    PermissionSetV1,
)


class ContractAuthorityError(ValueError):
    """Two individually valid contracts do not close the same authority chain."""


@dataclass(frozen=True, slots=True)
class ArtifactClosureResult:
    verified: bool
    errors: tuple[str, ...]


def _hash_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return "sha256:" + digest.hexdigest()


def _bound_file(repository_root: Path, relative: object, label: str, errors: list[str]) -> Path | None:
    if type(relative) is not str:
        errors.append(f"{label}_path_invalid")
        return None
    root = repository_root.resolve()
    candidate = root / relative
    try:
        if candidate.is_symlink() or not candidate.resolve().is_relative_to(root) or not candidate.is_file():
            errors.append(f"{label}_path_invalid")
            return None
    except OSError:
        errors.append(f"{label}_path_invalid")
        return None
    return candidate


def verify_organ_artifact_closure(organ: OrganManifestV1, repository_root: Path) -> ArtifactClosureResult:
    """Resolve every organ content address against bounded repository artifact stores."""

    errors: list[str] = []
    root = repository_root.resolve()
    source = _bound_file(root, organ.source["path"], "source", errors)
    runtime = _bound_file(root, organ.runtime["entrypoint"], "runtime", errors)
    if source is not None:
        observed = _hash_file(source)
        if observed != organ.source["tree_digest"]:
            errors.append("source_tree_digest_mismatch")
        if observed != organ.source["entrypoint_digest"]:
            errors.append("source_entrypoint_digest_mismatch")
    if runtime is not None and _hash_file(runtime) != organ.runtime["identity_digest"]:
        errors.append("runtime_identity_digest_mismatch")

    required = {
        str(organ.schemas["input_digest"]),
        str(organ.schemas["output_digest"]),
        str(organ.verification["public_verifier_digest"]),
        *(str(item) for item in organ.verification["destructive_control_digests"]),
        *(str(item) for item in organ.receipts["source_receipt_digests"]),
        *(str(item) for item in organ.receipts["test_receipt_digests"]),
    }
    index_relative = Path("organ-manifests") / f"{organ.organ_id}.artifact-bindings.json"
    index_candidate = root / index_relative
    if not index_candidate.exists():
        return ArtifactClosureResult(False, ("artifact_binding_index_missing",))
    index_path = _bound_file(root, index_relative.as_posix(), "artifact_binding_index", errors)
    if index_path is None:
        return ArtifactClosureResult(False, tuple(errors))
    try:
        raw_index = strict_json_loads(index_path.read_bytes())
        if type(raw_index) is not dict or set(raw_index) != {"schema", "organ_id", "bindings"}:
            raise ValueError
        if raw_index["schema"] != "chimera_foundry.artifact_binding_index/v1":
            raise ValueError
        if raw_index["organ_id"] != organ.organ_id or type(raw_index["bindings"]) is not list:
            raise ValueError
        bindings = tuple(
            ArtifactRefV1.from_mapping(item, f"artifact_binding_index/bindings/{index}")
            for index, item in enumerate(raw_index["bindings"])
        )
        if len(bindings) != len({item.digest for item in bindings}):
            raise ValueError
        if len(bindings) != len({item.path for item in bindings}):
            raise ValueError
    except (ContractCanonicalizationError, OSError, UnicodeError, ValueError):
        return ArtifactClosureResult(False, ("artifact_binding_index_invalid",))

    indexed = {item.digest for item in bindings}
    for digest in sorted(indexed - required):
        errors.append(f"unexpected_content_digest:{digest}")
    observed_digests: set[str] = set()
    for binding in bindings:
        candidate = _bound_file(root, binding.path, "artifact_binding", errors)
        if candidate is not None and _hash_file(candidate) == binding.digest:
            observed_digests.add(binding.digest)
    for digest in sorted(required - observed_digests):
        errors.append(f"unresolved_content_digest:{digest}")
    return ArtifactClosureResult(not errors, tuple(errors))


def _mode_within(child_mode: str, child_values: tuple[str, ...], parent_mode: str, parent_values: tuple[str, ...]) -> bool:
    if child_mode == "denied":
        return True
    return parent_mode == "allowlist" and set(child_values) <= set(parent_values)


def _permissions_within(child: PermissionSetV1, parent: PermissionSetV1) -> bool:
    return (
        set(child.read_roots) <= set(parent.read_roots)
        and set(child.write_roots) <= set(parent.write_roots)
        and _mode_within(child.network_mode, child.network_allowlist, parent.network_mode, parent.network_allowlist)
        and _mode_within(
            child.subprocess_mode,
            child.subprocess_allowlist,
            parent.subprocess_mode,
            parent.subprocess_allowlist,
        )
    )


def validate_adapter_claim_scope(adapter: AdapterManifestV1, organ: OrganManifestV1) -> None:
    """Refuse adapters that rewrite wrapped identity, permissions, schemas, or claims."""

    if adapter.wrapped_organ_digest != organ.digest:
        raise ContractAuthorityError("adapter wrapped-organ digest does not match the organ")
    expected_claim_digest = contract_digest("chimera_foundry.claim_scope/v1", organ.to_mapping()["claims"])
    if adapter.wrapped_claim_digest != expected_claim_digest:
        raise ContractAuthorityError("adapter wrapped-claim digest does not match the organ")
    if not set(adapter.claims["permitted"]) <= set(organ.claims["permitted"]):
        raise ContractAuthorityError("adapter expands the organ's permitted claim scope")
    if not set(adapter.claims["forbidden"]) >= set(organ.claims["forbidden"]):
        raise ContractAuthorityError("adapter removes an organ prohibition")
    if not _permissions_within(adapter.permissions, organ.permissions):
        raise ContractAuthorityError("adapter expands the organ's permissions")
    if adapter.schemas["wrapped_input_digest"] != organ.schemas["input_digest"]:
        raise ContractAuthorityError("adapter wrapped input schema does not match the organ")
    if adapter.schemas["wrapped_output_digest"] != organ.schemas["output_digest"]:
        raise ContractAuthorityError("adapter wrapped output schema does not match the organ")


def validate_receipt_against_envelope(receipt: ExecutionReceiptV1, envelope: ExecutionEnvelopeV1) -> None:
    """Prove a receipt closes the exact execution authority it claims to answer."""

    comparisons = (
        (receipt.envelope_digest, envelope.digest, "envelope digest"),
        (receipt.organ_manifest_digest, envelope.organ_manifest_digest, "organ-manifest digest"),
        (receipt.output_schema_digest, envelope.output_schema_digest, "output-schema digest"),
        (receipt.verifier_digest, envelope.verifier_digest, "verifier digest"),
        (receipt.upstream_event_chain_head, envelope.upstream_event_chain_head, "upstream chain head"),
    )
    for observed, expected, label in comparisons:
        if observed != expected:
            raise ContractAuthorityError(f"receipt {label} does not match its envelope")
    usage = receipt.resource_usage
    budget = envelope.resources
    if (
        usage.wall_time_ms > budget.wall_time_ms
        or usage.cpu_time_ms > budget.cpu_time_ms
        or usage.peak_memory_bytes > budget.memory_bytes
        or usage.output_bytes > budget.output_bytes
    ):
        raise ContractAuthorityError("receipt resource usage exceeds its envelope budget")
    prefix = envelope.output_root + "/"
    if any(item.path != envelope.output_root and not item.path.startswith(prefix) for item in receipt.output_artifacts):
        raise ContractAuthorityError("receipt output artifact escapes the envelope output root")


__all__ = [
    "ArtifactClosureResult",
    "ContractAuthorityError",
    "validate_adapter_claim_scope",
    "validate_receipt_against_envelope",
    "verify_organ_artifact_closure",
]
