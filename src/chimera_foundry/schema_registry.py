"""Content-addressed registry for Chimera Foundry public contract schemas."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType


class ContractSchemaError(ValueError):
    """A schema tag or repository schema artifact failed closed."""


@dataclass(frozen=True, slots=True)
class SchemaBinding:
    tag: str
    path: Path
    sha256: str


PUBLIC_SCHEMA_TAGS = (
    "chimera_foundry.organ_manifest/v2",
    "chimera_foundry.adapter_manifest/v1",
    "chimera_foundry.execution_envelope/v1",
    "chimera_foundry.execution_receipt/v1",
    "chimera_foundry.claim_record/v1",
)


GIFT_SCHEMA_TAGS = (
    "chimera_foundry.wren_gift_manifest/v1",
    "chimera_foundry.wren_gift_operator_deck/v1",
    "chimera_foundry.wren_gift_audio_render_receipt/v1",
)


_SHARED_DEFINITIONS = SchemaBinding(
    "chimera_foundry.internal_contract_definitions/v1",
    Path("schemas/foundry-contract-defs-v1.schema.json"),
    "bfa229f1aea39ef18e0b53e62e7eecfe4ee0ea916a008e287da79ec4bd020973",
)


_BINDINGS = MappingProxyType(
    {
        "chimera_foundry.organ_manifest/v2": SchemaBinding(
            "chimera_foundry.organ_manifest/v2",
            Path("schemas/organ-manifest-v2.schema.json"),
            "e9d37e1e19fbd6fcb10862077d166dc74742ea3c9a65e186d04818142b7f28b8",
        ),
        "chimera_foundry.adapter_manifest/v1": SchemaBinding(
            "chimera_foundry.adapter_manifest/v1",
            Path("schemas/adapter-manifest-v1.schema.json"),
            "37ca02db7f2e58311f13295bf7573e42763f94f9cbc6119884e1036910e564ed",
        ),
        "chimera_foundry.execution_envelope/v1": SchemaBinding(
            "chimera_foundry.execution_envelope/v1",
            Path("schemas/execution-envelope-v1.schema.json"),
            "1c94e8a6083074c07bf1381ca9df5d5a1beeb8cc5c8b852503b618f9d1f9d2cd",
        ),
        "chimera_foundry.execution_receipt/v1": SchemaBinding(
            "chimera_foundry.execution_receipt/v1",
            Path("schemas/execution-receipt-v1.schema.json"),
            "e936b88a6ac4d94f4b6c8f1ca1ad6fdc7167d0c323bef76559d52bbc9c96df97",
        ),
        "chimera_foundry.claim_record/v1": SchemaBinding(
            "chimera_foundry.claim_record/v1",
            Path("schemas/claim-record-v1.schema.json"),
            "e5f145f35d9b484ec9df064974e463c568bc96d784b288106161f2990b6966fc",
        ),
        "chimera_foundry.wren_gift_manifest/v1": SchemaBinding(
            "chimera_foundry.wren_gift_manifest/v1",
            Path("schemas/wren-gift-manifest-v1.schema.json"),
            "3da0bf86a53d0bab79fefe33eca653fc9fb82acb6628fa7b99f41e6caf90ab46",
        ),
        "chimera_foundry.wren_gift_operator_deck/v1": SchemaBinding(
            "chimera_foundry.wren_gift_operator_deck/v1",
            Path("schemas/wren-gift-operator-deck-v1.schema.json"),
            "aea9d4131e3075916788162129aafdc029f25b294e3b585e0a2c02b53ee9a628",
        ),
        "chimera_foundry.wren_gift_audio_render_receipt/v1": SchemaBinding(
            "chimera_foundry.wren_gift_audio_render_receipt/v1",
            Path("schemas/wren-gift-audio-render-receipt-v1.schema.json"),
            "e4b5cfede4b51afa42dd5cc05547b1be3d3b502e703bad0e77eeb7279054ce87",
        ),
    }
)


def _verified_bytes(binding: SchemaBinding, repository_root: Path) -> bytes:
    root = repository_root.resolve()
    candidate = (root / binding.path).resolve()
    if not candidate.is_relative_to(root):
        raise ContractSchemaError("schema path escapes repository root")
    try:
        raw = candidate.read_bytes()
    except OSError as exc:
        raise ContractSchemaError(f"schema file is unavailable: {binding.path.as_posix()}") from exc
    observed = hashlib.sha256(raw).hexdigest()
    if observed != binding.sha256:
        raise ContractSchemaError(
            f"schema digest mismatch for {binding.tag}: expected {binding.sha256}, observed {observed}"
        )
    return raw


def schema_binding(tag: str, repository_root: Path) -> SchemaBinding:
    """Return a public binding only when its repository bytes still match."""

    try:
        binding = _BINDINGS[tag]
    except (KeyError, TypeError) as exc:
        raise ContractSchemaError(f"unknown contract schema tag: {tag!r}") from exc
    _verified_bytes(binding, repository_root)
    _verified_bytes(_SHARED_DEFINITIONS, repository_root)
    return binding


def _closed_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ContractSchemaError(f"duplicate key in schema document: {key}")
        result[key] = value
    return result


def load_schema(tag: str, repository_root: Path) -> dict[str, object]:
    """Load a digest-verified public schema document."""

    try:
        binding = _BINDINGS[tag]
    except (KeyError, TypeError) as exc:
        raise ContractSchemaError(f"unknown contract schema tag: {tag!r}") from exc
    raw = _verified_bytes(binding, repository_root)
    _verified_bytes(_SHARED_DEFINITIONS, repository_root)
    try:
        document = json.loads(raw, object_pairs_hook=_closed_object)
    except ContractSchemaError:
        raise
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise ContractSchemaError(f"invalid schema JSON for {tag}") from exc
    if not isinstance(document, dict):
        raise ContractSchemaError(f"schema document for {tag} is not an object")
    return document


__all__ = [
    "PUBLIC_SCHEMA_TAGS",
    "GIFT_SCHEMA_TAGS",
    "ContractSchemaError",
    "SchemaBinding",
    "load_schema",
    "schema_binding",
]
