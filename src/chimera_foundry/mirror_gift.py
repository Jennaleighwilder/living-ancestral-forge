"""Compile the sealed Forge run and Mirror Dyad read into a portable Wren gift."""

from __future__ import annotations

import hashlib
import io
import json
import os
import re
import stat
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, Sequence

from ancestral_forge.web_runtime import WebRunResult
from ancestral_forge.replay import semantic_seal
from ancestral_forge.specimen import build_specimen

from .canonical import canonical_json_bytes
from .gift_manifest import GiftDescriptorV1, GiftManifestV1, compile_gift, verify_gift
from .mirror_dossier import (
    MIRROR_DYAD_ROOMS,
    build_collaboration_claim,
    build_mirror_dossier,
    build_mirror_observation,
    build_mirror_reflection,
    verify_mirror_dossier,
)
from .mirror_engine_adapter import load_mirror_engine, mirror_engine_source_digest
from .murder_capsule import MurderCapsuleArtifact, verify_murder_capsule


_DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")
_HASH = re.compile(r"^[0-9a-f]{64}$")
_IDENTIFIER = re.compile(r"^[a-z][a-z0-9_]{0,127}$")
_MODEL_PROTOCOL = "mirror_dyad_phase_two/v1"
_BATCH_SCHEMA = "chimera_foundry.mirror_reflection_batch/v1"
_HANDOFF_SCHEMA = "chimera_foundry.mirror_gift_handoff/v1"
_ENGINE_VERSION = "west-os-mirror-features/2026-12-04"
_CONFIGURED_REFLECTION_MODEL = os.environ.get("MIRROR_REFLECTION_MODEL", "openai/gpt-5.4")
_CONFIGURED_REFLECTION_PROVIDER = os.environ.get("MIRROR_REFLECTION_PROVIDER", "openai")
_TERMINAL_EVENT_PRIORITY = {
    1: ("run.opened", "task.declared"),
    2: ("children.ranked",),
    3: ("public.case_failed", "public.case_passed"),
    4: ("hidden.access_consumed",),
    5: ("rollback.restored",),
    6: ("lineage.edge_created", "admission.aborted", "admission.prepared"),
    7: ("manifest.sealed",),
}

PINNED_MIRROR_ENGINE_PATH = Path(__file__).with_name("vendor") / "mirror_protocol_features_20261204.py"
PINNED_MIRROR_ENGINE_DIGEST = "sha256:3676dd2869e3fe71fb7ca80c86dcc02b265a9ef7a95ed2331af5337200232878"


class MirrorGiftError(ValueError):
    """The proposed artifact is not the exact sealed Forge/Mirror handoff."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise MirrorGiftError(message)


def _exact_keys(value: object, expected: Sequence[str], path: str) -> Mapping[str, object]:
    _require(type(value) is dict, f"{path} must be an object")
    observed = set(value)
    wanted = set(expected)
    _require(observed == wanted, f"{path} fields differ; missing={sorted(wanted-observed)}, unknown={sorted(observed-wanted)}")
    return value


def _digest(value: object, path: str) -> str:
    _require(type(value) is str and _DIGEST.fullmatch(value) is not None, f"{path} must be a SHA-256 digest")
    return value


def _hash(value: object, path: str) -> str:
    _require(type(value) is str and _HASH.fullmatch(value) is not None, f"{path} must be a 64-hex hash")
    return value


def _text(value: object, path: str, maximum: int = 100_000) -> str:
    _require(type(value) is str and 0 < len(value) <= maximum, f"{path} must be nonempty bounded text")
    return value


def _integer(value: object, path: str, minimum: int = 0, maximum: int = 9_007_199_254_740_991) -> int:
    _require(type(value) is int and minimum <= value <= maximum, f"{path} must be an integer in [{minimum}, {maximum}]")
    return value


def _content_digest(value: object) -> str:
    return "sha256:" + hashlib.sha256(_json_bytes(value)).hexdigest()


def _json_bytes(value: object) -> bytes:
    return json.dumps(
        value,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")


def _terminal_event_ids(events: object, run_id: str) -> dict[int, str]:
    _require(type(events) is list and bool(events), "sealed run events must be a nonempty array")
    normalized: list[Mapping[str, object]] = []
    seen: set[str] = set()
    for index, event in enumerate(events):
        _require(type(event) is dict, f"events/{index} must be an object")
        event_id = _digest(event.get("event_id"), f"events/{index}/event_id")
        _require(event_id not in seen, f"events/{index} repeats an event id")
        _require(event.get("run_id") == run_id, f"events/{index} belongs to another run")
        _text(event.get("event_type"), f"events/{index}/event_type", 128)
        seen.add(event_id)
        normalized.append(event)
    result: dict[int, str] = {}
    for room, priorities in _TERMINAL_EVENT_PRIORITY.items():
        for event_type in priorities:
            match = next((event for event in reversed(normalized) if event["event_type"] == event_type), None)
            if match is not None:
                # Room VII crosses the storage boundary. Its Mirror answer binds
                # to the separately verified semantic seal, while the raw
                # manifest event continues to attest the exact SQLite bytes.
                result[room] = semantic_seal(dict(match))["event_id"] if room == 7 else match["event_id"]
                break
        _require(room in result, f"sealed run has no terminal event for room {room}")
    return result


def _compile_observations(
    raw: Sequence[Mapping[str, object]],
    *,
    terminal_event_ids: Mapping[int, str],
) -> list[dict[str, object]]:
    _require(type(raw) in (list, tuple) and len(raw) == 7, "Mirror gift requires all seven observations")
    compiled: list[dict[str, object]] = []
    expected = ("room", "questionId", "questionText", "answerText", "eventId")
    for index, value in enumerate(raw):
        row = _exact_keys(value, expected, f"observations/{index}")
        room = MIRROR_DYAD_ROOMS[index]
        _require(row["room"] == room.room, f"observations/{index} changed room order")
        _require(row["questionId"] == room.key, f"room {room.room} question id changed")
        _require(row["questionText"] == room.question, f"room {room.room} question wording changed")
        answer = _text(row["answerText"], f"observations/{index}/answerText")
        event_id = _digest(row["eventId"], f"observations/{index}/eventId")
        _require(event_id == terminal_event_ids[room.room], f"room {room.room} answer is not bound to its admitted terminal event")
        compiled.append(build_mirror_observation(room=room.room, answer_text=answer, event_refs=[event_id]))
    return compiled


def _validate_model_batch(
    value: Mapping[str, object],
    *,
    run_id: str,
    event_chain_head: str,
    raw_observations: Sequence[Mapping[str, object]],
) -> dict[str, object]:
    keys = (
        "schema", "runId", "eventChainHead", "observationsDigest", "protocol",
        "authorIdentityDigest", "model", "reflections", "collaborationContract", "batchDigest",
    )
    batch = dict(_exact_keys(value, keys, "reflection_batch"))
    _require(batch["schema"] == _BATCH_SCHEMA, "reflection batch schema changed")
    _require(batch["runId"] == run_id, "reflection batch belongs to another run")
    _require(batch["eventChainHead"] == event_chain_head, "reflection batch cites another event chain")
    _require(batch["observationsDigest"] == _content_digest(raw_observations), "reflection batch observation digest does not match")
    _require(batch["protocol"] == _MODEL_PROTOCOL, "reflection protocol changed")
    _digest(batch["authorIdentityDigest"], "reflection_batch/authorIdentityDigest")
    model = _exact_keys(
        batch["model"],
        (
            "requestedModelId", "requestedProviderId", "responseModelId", "responseId", "generatedAt", "inputTokens", "outputTokens",
            "zeroDataRetentionRequired", "promptTrainingDisallowed",
        ),
        "reflection_batch/model",
    )
    for key in ("requestedModelId", "requestedProviderId", "responseModelId", "responseId", "generatedAt"):
        _text(model[key], f"reflection_batch/model/{key}", 1_000)
    _integer(model["inputTokens"], "reflection_batch/model/inputTokens")
    _integer(model["outputTokens"], "reflection_batch/model/outputTokens")
    _require(model["zeroDataRetentionRequired"] is True, "reflection model receipt did not require zero data retention")
    _require(model["promptTrainingDisallowed"] is True, "reflection model receipt did not disallow prompt training")
    expected_author = _content_digest({
        "schema": "chimera_foundry.mirror_reflection_author/v1",
        "requestedModelId": model["requestedModelId"],
        "requestedProviderId": model["requestedProviderId"],
        "protocol": _MODEL_PROTOCOL,
        "privacy": {"zeroDataRetention": True, "disallowPromptTraining": True},
    })
    _require(batch["authorIdentityDigest"] == expected_author, "reflection batch author identity does not match its model receipt")
    _require(model["requestedModelId"] == _CONFIGURED_REFLECTION_MODEL, "reflection batch did not use the configured model")
    _require(model["requestedProviderId"] == _CONFIGURED_REFLECTION_PROVIDER, "reflection batch did not use the configured provider")

    reflections = batch["reflections"]
    _require(type(reflections) is list and len(reflections) == 7, "reflection batch requires seven reflections")
    reflection_keys = (
        "room", "openingQuote", "surfaceTruth", "sensoryMetaphor", "hiddenCost", "riskIfUnchanged",
        "symbols", "confidenceBp", "narrativeParagraphs",
    )
    for index, value in enumerate(reflections):
        reflection = _exact_keys(value, reflection_keys, f"reflection_batch/reflections/{index}")
        room = index + 1
        _require(reflection["room"] == room, f"reflection room {room} is out of order")
        quote = _text(reflection["openingQuote"], f"reflection_batch/reflections/{index}/openingQuote", 240)
        answer = raw_observations[index]["answerText"]
        _require(type(answer) is str and quote in answer, f"reflection room {room} opening quote is not verbatim")
        for key in ("surfaceTruth", "sensoryMetaphor", "hiddenCost", "riskIfUnchanged"):
            _text(reflection[key], f"reflection_batch/reflections/{index}/{key}", 4_000)
        symbols = reflection["symbols"]
        _require(type(symbols) is list and 1 <= len(symbols) <= 3, f"reflection room {room} must have one to three symbols")
        _require(all(type(symbol) is str and _IDENTIFIER.fullmatch(symbol) for symbol in symbols), f"reflection room {room} has an invalid symbol")
        _require(len(symbols) == len(set(symbols)), f"reflection room {room} repeats a symbol")
        _integer(reflection["confidenceBp"], f"reflection_batch/reflections/{index}/confidenceBp", 0, 10_000)
        paragraphs = reflection["narrativeParagraphs"]
        _require(type(paragraphs) is list and 2 <= len(paragraphs) <= 4, f"reflection room {room} requires two to four paragraphs")
        for paragraph_index, paragraph in enumerate(paragraphs):
            _require(type(paragraph) is list and 4 <= len(paragraph) <= 7, f"reflection room {room} paragraph {paragraph_index} requires four to seven sentences")
            for sentence_index, sentence in enumerate(paragraph):
                _text(sentence, f"reflection_batch/reflections/{index}/narrativeParagraphs/{paragraph_index}/{sentence_index}", 1_500)
        _require(paragraphs[0][0].startswith(quote), f"reflection room {room} narrative does not start with its verbatim quote")

    claims = batch["collaborationContract"]
    _require(type(claims) is list and 1 <= len(claims) <= 12, "reflection batch requires one to twelve collaboration claims")
    claim_ids: set[str] = set()
    for index, value in enumerate(claims):
        claim = _exact_keys(value, ("claimId", "classification", "statement", "evidenceRooms", "confidenceBp"), f"reflection_batch/collaborationContract/{index}")
        claim_id = claim["claimId"]
        _require(type(claim_id) is str and _IDENTIFIER.fullmatch(claim_id) is not None, f"collaboration claim {index} has an invalid id")
        _require(claim_id not in claim_ids, f"collaboration claim {claim_id} is repeated")
        claim_ids.add(claim_id)
        _require(claim["classification"] in {"USER_DECLARED", "OBSERVED", "MIRROR_INFERENCE"}, f"collaboration claim {claim_id} has an invalid classification")
        _text(claim["statement"], f"reflection_batch/collaborationContract/{index}/statement", 4_000)
        rooms = claim["evidenceRooms"]
        _require(type(rooms) is list and 1 <= len(rooms) <= 7, f"collaboration claim {claim_id} has no evidence rooms")
        _require(all(type(room) is int and 1 <= room <= 7 for room in rooms), f"collaboration claim {claim_id} cites an invalid room")
        _require(len(rooms) == len(set(rooms)), f"collaboration claim {claim_id} repeats an evidence room")
        _integer(claim["confidenceBp"], f"reflection_batch/collaborationContract/{index}/confidenceBp", 0, 10_000)

    observed_digest = _digest(batch["batchDigest"], "reflection_batch/batchDigest")
    unsigned = {key: item for key, item in batch.items() if key != "batchDigest"}
    _require(observed_digest == _content_digest(unsigned), "reflection batch digest does not match")
    return batch


def _deterministic_zip(root: Path) -> bytes:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for path in sorted(item for item in root.rglob("*") if item.is_file()):
            relative = path.relative_to(root).as_posix()
            info = zipfile.ZipInfo(relative, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, path.read_bytes())
    return stream.getvalue()


@dataclass(frozen=True, slots=True)
class MirrorGiftArtifact:
    archive_bytes: bytes
    archive_sha256: str
    gift_root_digest: str
    dossier_digest: str
    manifest_bytes: bytes
    filename: str


def _verified_parent_manifest(parent: MirrorGiftArtifact, *, run_id: str) -> GiftManifestV1:
    _require(type(parent) is MirrorGiftArtifact, "parent gift is invalid")
    observed_archive_digest = "sha256:" + hashlib.sha256(parent.archive_bytes).hexdigest()
    _require(observed_archive_digest == parent.archive_sha256, "parent gift archive digest changed")
    try:
        manifest_value = json.loads(parent.manifest_bytes)
        _require(canonical_json_bytes(manifest_value) == parent.manifest_bytes, "parent gift manifest is not canonical JSON")
        manifest = GiftManifestV1.from_mapping(manifest_value)
        _require(manifest.gift_root_digest == parent.gift_root_digest, "parent gift root changed")
        _require(manifest.run_id == run_id, "parent gift belongs to another Forge run")
        _require(manifest.generation == 0, "final Murder gift requires a generation-zero preseal parent")
        expected_names = {"GIFT_MANIFEST.json", *(item.path for item in manifest.files)}
        with zipfile.ZipFile(io.BytesIO(parent.archive_bytes)) as archive:
            names = archive.namelist()
            _require(len(names) == len(set(names)) and set(names) == expected_names, "parent gift archive inventory changed")
            _require(archive.read("GIFT_MANIFEST.json") == parent.manifest_bytes, "parent gift manifest bytes changed")
            for item in manifest.files:
                raw = archive.read(item.path)
                _require(len(raw) == item.byte_count, f"parent gift byte count changed: {item.path}")
                _require("sha256:" + hashlib.sha256(raw).hexdigest() == item.sha256, f"parent gift digest changed: {item.path}")
    except (json.JSONDecodeError, KeyError, zipfile.BadZipFile) as error:
        raise MirrorGiftError("parent gift archive is not a valid Wren gift") from error
    return manifest


def compile_mirror_wren_gift(
    *,
    run: WebRunResult,
    observations: Sequence[Mapping[str, object]],
    reflection_batch: Mapping[str, object],
    human_subject_token: str,
    consent: Mapping[str, bool],
    generation: int = 0,
    parent_gift_digest: str | None = None,
    parent_dossier_digest: str | None = None,
    murder_capsule: MurderCapsuleArtifact | None = None,
    parent_gift: MirrorGiftArtifact | None = None,
) -> MirrorGiftArtifact:
    """Close a seven-room run into a model-read, independently verifiable handoff."""

    _require(type(run) is WebRunResult, "run must be a sealed WebRunResult")
    _require(hashlib.sha256(run.archive_bytes).hexdigest() == run.archive_sha256, "Forge archive bytes changed")
    response = run.response
    _require(type(response) is dict and response.get("status") == "SEALED", "Forge run is not sealed")
    run_id = _digest(response.get("run_id"), "run/run_id")
    bundle = response.get("bundle")
    _require(type(bundle) is dict, "run bundle is absent")
    _require(bundle.get("run_id") == run_id, "run bundle belongs to another run")
    physical_event_head = _hash(bundle.get("event_chain_head"), "run/bundle/event_chain_head")
    replay = _hash(bundle.get("replay_checksum"), "run/bundle/replay_checksum")
    commission = _hash(bundle.get("canonical_payload_sha256"), "run/bundle/canonical_payload_sha256")
    terminal_ids = _terminal_event_ids(response.get("events"), run_id)
    raw_terminal = response["events"][-1]
    _require(raw_terminal.get("event_hash") == physical_event_head, "run event chain does not end at the sealed bundle head")
    portable_seal = semantic_seal(dict(raw_terminal))
    portable_event_head = _hash(portable_seal.get("event_hash"), "run/semantic_seal/event_hash")
    canonical_seal = response["evidence"]["canonicalPayload"]["payload"]["semantic_seal"]
    _require(portable_seal == canonical_seal, "run semantic seal differs from its canonical evidence")
    compiled_observations = _compile_observations(observations, terminal_event_ids=terminal_ids)
    batch = _validate_model_batch(
        reflection_batch,
        run_id=run_id,
        event_chain_head=portable_event_head,
        raw_observations=observations,
    )
    engine_digest = mirror_engine_source_digest(PINNED_MIRROR_ENGINE_PATH)
    _require(engine_digest == PINNED_MIRROR_ENGINE_DIGEST, "vendored Mirror engine changed from its pinned identity")
    engine = load_mirror_engine(
        PINNED_MIRROR_ENGINE_PATH,
        expected_digest=PINNED_MIRROR_ENGINE_DIGEST,
        engine_version=_ENGINE_VERSION,
    )
    signal = engine.signal_packet(compiled_observations, lane="FULL_DYAD")
    reflections = [
        build_mirror_reflection(
            observation=compiled_observations[index],
            surface_truth=value["surfaceTruth"],
            sensory_metaphor=value["sensoryMetaphor"],
            hidden_cost=value["hiddenCost"],
            risk_if_unchanged=value["riskIfUnchanged"],
            symbols=value["symbols"],
            confidence_bp=value["confidenceBp"],
            author_identity_digest=batch["authorIdentityDigest"],
        )
        for index, value in enumerate(batch["reflections"])
    ]
    claims = [
        build_collaboration_claim(
            claim_id=value["claimId"],
            classification=value["classification"],
            statement=value["statement"],
            evidence_refs=[compiled_observations[room - 1]["observation_id"] for room in value["evidenceRooms"]],
            confidence_bp=value["confidenceBp"],
        )
        for value in batch["collaborationContract"]
    ]
    dossier = build_mirror_dossier(
        run_id=run_id,
        event_chain_head="sha256:" + portable_event_head,
        counterpart_digest=batch["authorIdentityDigest"],
        human_subject_token=_digest(human_subject_token, "human_subject_token"),
        engine_identity_digest=engine_digest,
        generation=generation,
        parent_dossier_digest=parent_dossier_digest,
        consent=consent,
        observations=compiled_observations,
        signal_packets=[signal],
        reflections=reflections,
        collaboration_contract=claims,
    )
    dossier_check = verify_mirror_dossier(dossier)
    _require(dossier_check.verified, f"compiled Mirror dossier did not verify: {dossier_check.errors}")
    murder_roles: dict[str, str] = {}
    conductor: Mapping[str, object] | None = None
    gift_classification = "ADMITTED_OPERATOR"
    if murder_capsule is not None:
        _require(type(murder_capsule) is MurderCapsuleArtifact, "Murder capsule is invalid")
        murder_check = verify_murder_capsule(
            murder_capsule.files,
            original_bundle_bytes=run.archive_bytes,
        )
        _require(murder_check.verified, f"Murder capsule did not verify against the Forge bundle: {murder_check.errors}")
        conductor = json.loads(murder_capsule.files["murder/conductor-receipt.json"])
        _require(conductor.get("run_id") == run_id, "Murder capsule belongs to another Forge run")
        inventory = murder_capsule.manifest.get("files")
        _require(type(inventory) is list, "Murder capsule inventory is absent")
        murder_roles = {
            str(item["path"]): str(item["role"])
            for item in inventory
            if type(item) is dict
        }
        _require(set(murder_roles) == set(murder_capsule.files) - {"murder/capsule-manifest.json"}, "Murder capsule role inventory changed")
        murder_roles["murder/capsule-manifest.json"] = "murder-capsule-manifest"
        gift_classification = "ADMITTED_OPERATOR" if murder_check.classification == "HARMONY" else "SEALED_NEGATIVE"

    gift_generation = generation
    if parent_gift is not None:
        parent_manifest = _verified_parent_manifest(parent_gift, run_id=run_id)
        _require(parent_gift.dossier_digest == dossier["dossier_digest"], "parent gift Mirror dossier changed")
        _require(
            parent_manifest.operator_deck_digest == parent_gift.dossier_digest,
            "parent gift manifest does not bind its Mirror dossier",
        )
        if parent_gift_digest is not None:
            _require(parent_gift_digest == parent_gift.archive_sha256, "declared parent gift digest changed")
        gift_generation = parent_manifest.generation + 1
        parent_gift_digest = parent_gift.archive_sha256
        if conductor is not None:
            _require(
                conductor.get("mirror_dossier_sha256") == parent_gift.dossier_digest.removeprefix("sha256:"),
                "Conductor does not bind the parent Mirror dossier",
            )
            _require(
                conductor.get("gift_manifest_sha256") == parent_gift.gift_root_digest.removeprefix("sha256:"),
                "Conductor does not bind the parent gift manifest",
            )

    read_order = [
        "GIFT_MANIFEST.json",
        "mirror/handoff.json",
        "forge/SPECIMEN_README.md",
        "forge/specimen.zip",
        "mirror/dossier.json",
        "mirror/observations.json",
        "mirror/reflections.json",
        "forge/verified-bundle.zip",
    ]
    if murder_capsule is not None:
        read_order[2:2] = [
            "murder/capsule-manifest.json",
            "murder/verify.mjs",
            "murder/conductor-receipt.json",
        ]
    if parent_gift is not None:
        read_order[2:2] = [
            "lineage/parent-manifest.json",
            "lineage/parent-preseal.wren-gift",
        ]
    handoff = {
        "schema": _HANDOFF_SCHEMA,
        "giftPurpose": "portable_human_ai_collaboration_handoff",
        "dossierDigest": dossier["dossier_digest"],
        "reflectionBatchDigest": batch["batchDigest"],
        "engineIdentityDigest": engine_digest,
        "continuationMode": "DESCENDANT_ONLY",
        "readOrder": read_order,
    }

    with tempfile.TemporaryDirectory(prefix="mirror-wren-gift-") as directory:
        root = Path(directory)
        with tempfile.TemporaryDirectory(dir=root, prefix=".specimen-build-") as specimen_directory:
            specimen_stage = Path(specimen_directory)
            source_archive = specimen_stage / "verified-bundle.zip"
            source_archive.write_bytes(run.archive_bytes)
            specimen = build_specimen(source_archive, specimen_stage / "extracted")
        specimen_guide = f"""# Verify the Forge specimen before reading the Mirror dossier

`forge/specimen.zip` contains the authoritative extracted per-run specimen for `{run_id}`.
Its specimen root digest is `{specimen.specimen_root_digest}`.

Extract it into an empty directory, enter that directory, and run:

```sh
python3 verifier/verify.py .
python3 -m unittest discover -s tests -v
```

Stop if either command fails. Read `prompts/VERIFY_BEFORE_INTERPRETING.md` before interpretation and `prompts/COLD_AI_HANDOFF.md` before an AI-to-AI continuation. The prompt is an evaluation protocol; its presence is not a claim that the two-model launch gate has passed.
""".encode("utf-8")
        files = {
            "forge/verified-bundle.zip": run.archive_bytes,
            "forge/specimen.zip": specimen.archive_bytes,
            "forge/SPECIMEN_README.md": specimen_guide,
            "mirror/dossier.json": canonical_json_bytes(dossier),
            "mirror/engine.py": PINNED_MIRROR_ENGINE_PATH.read_bytes(),
            "mirror/handoff.json": _json_bytes(handoff),
            "mirror/observations.json": canonical_json_bytes(compiled_observations),
            "mirror/reflections.json": _json_bytes(batch),
        }
        if murder_capsule is not None:
            files.update(murder_capsule.files)
        if parent_gift is not None:
            files.update({
                "lineage/parent-manifest.json": parent_gift.manifest_bytes,
                "lineage/parent-preseal.wren-gift": parent_gift.archive_bytes,
            })
        for name, raw in files.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(raw)
        _require(files["forge/verified-bundle.zip"] == run.archive_bytes, "original Forge bundle changed while adding Murder capsule")
        descriptor = GiftDescriptorV1(
            classification=gift_classification,
            generation=gift_generation,
            parent_gift_digest=parent_gift_digest,
            run_id=run_id,
            commission_digest="sha256:" + commission,
            event_chain_head="sha256:" + portable_event_head,
            replay_digest="sha256:" + replay,
            operator_deck_digest=dossier["dossier_digest"],
            media_mode="NONE",
            roles={
                "forge/verified-bundle.zip": "source-seal",
                "forge/specimen.zip": "source-seal",
                "forge/SPECIMEN_README.md": "human-guide",
                "mirror/dossier.json": "mirror-dossier",
                "mirror/engine.py": "operator",
                "mirror/handoff.json": "ai-handoff",
                "mirror/observations.json": "mirror-observation-ledger",
                "mirror/reflections.json": "mirror-reflection",
                **({
                    "lineage/parent-manifest.json": "lineage",
                    "lineage/parent-preseal.wren-gift": "source-seal",
                } if parent_gift is not None else {}),
                **murder_roles,
            },
        )
        manifest = compile_gift(root, descriptor)
        verification = verify_gift(root)
        _require(verification.verified, f"compiled Wren gift did not verify: {verification.errors}")
        manifest_bytes = (root / "GIFT_MANIFEST.json").read_bytes()
        archive_bytes = _deterministic_zip(root)

    return MirrorGiftArtifact(
        archive_bytes=archive_bytes,
        archive_sha256="sha256:" + hashlib.sha256(archive_bytes).hexdigest(),
        gift_root_digest=manifest.gift_root_digest,
        dossier_digest=dossier["dossier_digest"],
        manifest_bytes=manifest_bytes,
        filename=f"mirror-{run_id[7:19]}.wren-gift",
    )


__all__ = [
    "MirrorGiftArtifact",
    "MirrorGiftError",
    "PINNED_MIRROR_ENGINE_DIGEST",
    "PINNED_MIRROR_ENGINE_PATH",
    "compile_mirror_wren_gift",
]
