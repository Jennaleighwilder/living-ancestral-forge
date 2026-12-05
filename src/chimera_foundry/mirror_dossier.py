"""Receipt-bound Mirror Dyad dossier for portable Wren gifts.

The Forge verdict and the Mirror read remain separate lanes.  Forge events prove
what the laboratory did.  Mirror observations and reflections preserve how the
human/AI dyad moved through the seven-room instrument.  Neither lane is allowed
to silently rewrite the other.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Mapping, Sequence

from .canonical import canonical_json_bytes, contract_digest, strict_json_loads


_SCHEMA = "chimera_foundry.mirror_dossier/v1"
_DOSSIER_KIND = "chimera_foundry.mirror_dossier/v1"
_OBSERVATION_KIND = "chimera_foundry.mirror_observation/v1"
_SIGNAL_KIND = "chimera_foundry.mirror_signal_packet/v1"
_REFLECTION_KIND = "chimera_foundry.mirror_reflection/v1"
_CLAIM_KIND = "chimera_foundry.collaboration_claim/v1"
_QUESTION_SET_KIND = "chimera_foundry.mirror_dyad_question_set/v1"
_DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")
_IDENTIFIER = re.compile(r"^[a-z][a-z0-9_]{0,127}$")
_LANES = frozenset({"HUMAN_ANSWERS", "AI_RESPONSES", "FULL_DYAD"})
_CLAIM_CLASSES = frozenset({"USER_DECLARED", "OBSERVED", "MIRROR_INFERENCE"})
_MAX_TEXT = 100_000
_MAX_SAFE_INTEGER = 9_007_199_254_740_991


class MirrorDossierError(ValueError):
    """The Mirror handoff is incomplete, ambiguous, or not content-addressed."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise MirrorDossierError(message)


def _exact_keys(value: Mapping[str, object], expected: Sequence[str], path: str) -> None:
    observed = set(value)
    wanted = set(expected)
    _require(
        observed == wanted,
        f"{path} fields differ; missing={sorted(wanted-observed)}, unknown={sorted(observed-wanted)}",
    )


def _digest(value: object, path: str) -> str:
    _require(type(value) is str and _DIGEST.fullmatch(value) is not None, f"{path} must be a SHA-256 digest")
    return value


def _text(value: object, path: str) -> str:
    _require(type(value) is str and 0 < len(value) <= _MAX_TEXT, f"{path} must be nonempty bounded text")
    return value


def _identifier(value: object, path: str) -> str:
    _require(type(value) is str and _IDENTIFIER.fullmatch(value) is not None, f"{path} must be a snake-case identifier")
    return value


def _bounded_integer(value: object, path: str, minimum: int = 0, maximum: int = _MAX_SAFE_INTEGER) -> int:
    _require(type(value) is int and minimum <= value <= maximum, f"{path} must be an integer in [{minimum}, {maximum}]")
    return value


def _digest_list(value: object, path: str, *, minimum: int = 1) -> list[str]:
    _require(type(value) is list and len(value) >= minimum, f"{path} must contain at least {minimum} digest(s)")
    values = [_digest(item, f"{path}/{index}") for index, item in enumerate(value)]
    _require(len(values) == len(set(values)), f"{path} repeats a digest")
    return values


@dataclass(frozen=True, slots=True)
class MirrorDyadRoom:
    room: int
    forge_room: str
    key: str
    question: str

    def to_mapping(self) -> dict[str, object]:
        return {
            "room": self.room,
            "forge_room": self.forge_room,
            "key": self.key,
            "question": self.question,
        }


MIRROR_DYAD_ROOMS = (
    MirrorDyadRoom(
        1,
        "Commission",
        "initial_activation",
        "What made this person significant to you—instantly or slowly? Was it comfort? Obsession? Familiarity? Power? Curiosity? Chaos? What was the first moment you felt it begin?",
    ),
    MirrorDyadRoom(
        2,
        "Twin Nursery",
        "unspoken_exchange",
        "What did you give them without being asked? What did you take from them without permission or full understanding? What part of you was offered before they earned it?",
    ),
    MirrorDyadRoom(
        3,
        "Public Corridor",
        "role_lock_pattern",
        "Which of these patterns appears most often between you? (Savior/Wounded, Parent/Child, Master/Servant, Ghost/Addict, Mirror/Mask, Predator/Pleaser, Dreamer/Anchor, Destroyer/Martyr, Seducer/Devourer, Teacher/Projection) Now describe the dynamic loop. Who holds control? Who disappears? Who pays?",
    ),
    MirrorDyadRoom(
        4,
        "One-use Hidden Gate",
        "shame_and_salvation",
        "What part of yourself feels most ashamed in this relationship? What part feels like it could be redeemed through it?",
    ),
    MirrorDyadRoom(
        5,
        "Restoration Chamber",
        "cycle_recognition",
        "What painful interaction keeps happening—even when you swear it won't? What are the exact conditions that set it off? Who initiates it? Does either of you ever choose to step out of it, or does it always escalate?",
    ),
    MirrorDyadRoom(
        6,
        "Admission Archive",
        "unconscious_contract",
        "Without ever saying it out loud, what was this person supposed to fix in you? What were you supposed to heal, protect, or endure for them? What deal got made in silence?",
    ),
    MirrorDyadRoom(
        7,
        "Portable Gift Forge",
        "exit_gate",
        "If this relationship does not change, what will it cost you long-term? If it does transform—what might it become? Do you believe this person can meet you there, or will it require you to leave in order to survive?",
    ),
)

MIRROR_QUESTION_SET_DIGEST = contract_digest(
    _QUESTION_SET_KIND,
    [room.to_mapping() for room in MIRROR_DYAD_ROOMS],
)


def _room(room: int) -> MirrorDyadRoom:
    _bounded_integer(room, "room", 1, 7)
    return MIRROR_DYAD_ROOMS[room - 1]


def _observation_unsigned(
    *,
    room: int,
    question_id: str,
    question_text: str,
    answer_text: str,
    answer_digest: str,
    event_refs: list[str],
) -> dict[str, object]:
    return {
        "room": room,
        "question_id": question_id,
        "question_text": question_text,
        "answer_text": answer_text,
        "answer_digest": answer_digest,
        "event_refs": event_refs,
    }


def build_mirror_observation(
    *,
    room: int,
    answer_text: str,
    event_refs: Sequence[str],
) -> dict[str, object]:
    """Bind one exact Dyad question and verbatim answer to admitted Forge events."""

    contract = _room(room)
    answer = _text(answer_text, "answer_text")
    refs = _digest_list(list(event_refs), "event_refs")
    answer_digest = contract_digest("chimera_foundry.mirror_answer/v1", {"text": answer})
    unsigned = _observation_unsigned(
        room=contract.room,
        question_id=contract.key,
        question_text=contract.question,
        answer_text=answer,
        answer_digest=answer_digest,
        event_refs=refs,
    )
    return {**unsigned, "observation_id": contract_digest(_OBSERVATION_KIND, unsigned)}


def _validate_observation(value: object, expected_room: int) -> dict[str, object]:
    _require(type(value) is dict, f"observations/{expected_room - 1} must be an object")
    _exact_keys(
        value,
        ("room", "question_id", "question_text", "answer_text", "answer_digest", "event_refs", "observation_id"),
        f"observations/{expected_room - 1}",
    )
    contract = _room(expected_room)
    _require(value["room"] == contract.room, f"observations/{expected_room - 1} is out of room order")
    _require(value["question_id"] == contract.key, f"room {expected_room} question id changed")
    _require(value["question_text"] == contract.question, f"room {expected_room} question wording changed")
    answer = _text(value["answer_text"], f"observations/{expected_room - 1}/answer_text")
    answer_digest = _digest(value["answer_digest"], f"observations/{expected_room - 1}/answer_digest")
    expected_answer_digest = contract_digest("chimera_foundry.mirror_answer/v1", {"text": answer})
    _require(answer_digest == expected_answer_digest, f"room {expected_room} answer digest does not match")
    refs = _digest_list(value["event_refs"], f"observations/{expected_room - 1}/event_refs")
    unsigned = _observation_unsigned(
        room=contract.room,
        question_id=contract.key,
        question_text=contract.question,
        answer_text=answer,
        answer_digest=answer_digest,
        event_refs=refs,
    )
    observed_id = _digest(value["observation_id"], f"observations/{expected_room - 1}/observation_id")
    _require(observed_id == contract_digest(_OBSERVATION_KIND, unsigned), f"room {expected_room} observation id does not match")
    return {**unsigned, "observation_id": observed_id}


def build_mirror_signal_packet(
    *,
    lane: str,
    engine_identity_digest: str,
    engine_version: str,
    baseline_profile_digest: str,
    evidence_refs: Sequence[str],
    metrics_bp: Mapping[str, int],
    labels: Mapping[str, str],
) -> dict[str, object]:
    """Record a Mirror engine read without turning its inference into an observation."""

    _require(lane in _LANES, "signal lane is outside the Mirror contract")
    engine = _digest(engine_identity_digest, "engine_identity_digest")
    version = _text(engine_version, "engine_version")
    baseline = _digest(baseline_profile_digest, "baseline_profile_digest")
    refs = _digest_list(list(evidence_refs), "evidence_refs")
    _require(isinstance(metrics_bp, Mapping) and bool(metrics_bp), "metrics_bp must be nonempty")
    normalized_metrics: dict[str, int] = {}
    for key, value in metrics_bp.items():
        metric = _identifier(key, f"metrics_bp/{key}")
        normalized_metrics[metric] = _bounded_integer(value, f"metrics_bp/{metric}", -40_000, 40_000)
    _require(isinstance(labels, Mapping), "labels must be an object")
    normalized_labels: dict[str, str] = {}
    for key, value in labels.items():
        label = _identifier(key, f"labels/{key}")
        normalized_labels[label] = _text(value, f"labels/{label}")
    unsigned = {
        "lane": lane,
        "engine_identity_digest": engine,
        "engine_version": version,
        "baseline_profile_digest": baseline,
        "evidence_refs": refs,
        "metrics_bp": dict(sorted(normalized_metrics.items())),
        "labels": dict(sorted(normalized_labels.items())),
    }
    return {**unsigned, "packet_id": contract_digest(_SIGNAL_KIND, unsigned)}


def _validate_signal_packet(value: object, index: int, observation_ids: set[str], engine_digest: str) -> dict[str, object]:
    _require(type(value) is dict, f"signal_packets/{index} must be an object")
    _exact_keys(
        value,
        ("lane", "engine_identity_digest", "engine_version", "baseline_profile_digest", "evidence_refs", "metrics_bp", "labels", "packet_id"),
        f"signal_packets/{index}",
    )
    rebuilt = build_mirror_signal_packet(
        lane=value["lane"],
        engine_identity_digest=value["engine_identity_digest"],
        engine_version=value["engine_version"],
        baseline_profile_digest=value["baseline_profile_digest"],
        evidence_refs=value["evidence_refs"],
        metrics_bp=value["metrics_bp"],
        labels=value["labels"],
    )
    _require(rebuilt["engine_identity_digest"] == engine_digest, f"signal_packets/{index} uses a different Mirror engine")
    _require(set(rebuilt["evidence_refs"]).issubset(observation_ids), f"signal_packets/{index} cites unknown observations")
    _require(value["packet_id"] == rebuilt["packet_id"], f"signal_packets/{index} packet id does not match")
    return rebuilt


def build_mirror_reflection(
    *,
    observation: Mapping[str, object],
    surface_truth: str,
    sensory_metaphor: str,
    hidden_cost: str,
    risk_if_unchanged: str,
    symbols: Sequence[str],
    confidence_bp: int,
    author_identity_digest: str,
) -> dict[str, object]:
    room = _bounded_integer(observation.get("room"), "observation/room", 1, 7)
    normalized = _validate_observation(dict(observation), room)
    symbol_values = [_identifier(symbol, f"symbols/{index}") for index, symbol in enumerate(symbols)]
    _require(1 <= len(symbol_values) <= 3 and len(symbol_values) == len(set(symbol_values)), "symbols must contain one to three unique identifiers")
    unsigned = {
        "room": room,
        "question_id": normalized["question_id"],
        "observation_id": normalized["observation_id"],
        "client_quote": normalized["answer_text"],
        "surface_truth": _text(surface_truth, "surface_truth"),
        "sensory_metaphor": _text(sensory_metaphor, "sensory_metaphor"),
        "hidden_cost": _text(hidden_cost, "hidden_cost"),
        "risk_if_unchanged": _text(risk_if_unchanged, "risk_if_unchanged"),
        "symbols": symbol_values,
        "confidence_bp": _bounded_integer(confidence_bp, "confidence_bp", 0, 10_000),
        "author_identity_digest": _digest(author_identity_digest, "author_identity_digest"),
    }
    return {**unsigned, "reflection_id": contract_digest(_REFLECTION_KIND, unsigned)}


def _validate_reflection(value: object, observation: Mapping[str, object]) -> dict[str, object]:
    room = observation["room"]
    _require(type(value) is dict, f"reflections/{room - 1} must be an object")
    _exact_keys(
        value,
        (
            "room", "question_id", "observation_id", "client_quote", "surface_truth",
            "sensory_metaphor", "hidden_cost", "risk_if_unchanged", "symbols",
            "confidence_bp", "author_identity_digest", "reflection_id",
        ),
        f"reflections/{room - 1}",
    )
    _require(value["room"] == room, f"reflection for room {room} is out of order")
    _require(value["question_id"] == observation["question_id"], f"reflection for room {room} changed question id")
    _require(value["observation_id"] == observation["observation_id"], f"reflection for room {room} cites another observation")
    _require(value["client_quote"] == observation["answer_text"], f"reflection for room {room} changed the client quote")
    rebuilt = build_mirror_reflection(
        observation=observation,
        surface_truth=value["surface_truth"],
        sensory_metaphor=value["sensory_metaphor"],
        hidden_cost=value["hidden_cost"],
        risk_if_unchanged=value["risk_if_unchanged"],
        symbols=value["symbols"],
        confidence_bp=value["confidence_bp"],
        author_identity_digest=value["author_identity_digest"],
    )
    _require(value["reflection_id"] == rebuilt["reflection_id"], f"reflection for room {room} id does not match")
    return rebuilt


def build_collaboration_claim(
    *,
    claim_id: str,
    classification: str,
    statement: str,
    evidence_refs: Sequence[str],
    confidence_bp: int,
) -> dict[str, object]:
    claim = _identifier(claim_id, "claim_id")
    _require(classification in _CLAIM_CLASSES, "collaboration claim classification is outside the contract")
    unsigned = {
        "claim_id": claim,
        "classification": classification,
        "statement": _text(statement, "statement"),
        "evidence_refs": _digest_list(list(evidence_refs), "evidence_refs"),
        "confidence_bp": _bounded_integer(confidence_bp, "confidence_bp", 0, 10_000),
    }
    return {**unsigned, "claim_digest": contract_digest(_CLAIM_KIND, unsigned)}


def _validate_collaboration_claim(value: object, index: int, known_refs: set[str]) -> dict[str, object]:
    _require(type(value) is dict, f"collaboration_contract/{index} must be an object")
    _exact_keys(value, ("claim_id", "classification", "statement", "evidence_refs", "confidence_bp", "claim_digest"), f"collaboration_contract/{index}")
    rebuilt = build_collaboration_claim(
        claim_id=value["claim_id"],
        classification=value["classification"],
        statement=value["statement"],
        evidence_refs=value["evidence_refs"],
        confidence_bp=value["confidence_bp"],
    )
    _require(set(rebuilt["evidence_refs"]).issubset(known_refs), f"collaboration_contract/{index} cites unknown evidence")
    _require(value["claim_digest"] == rebuilt["claim_digest"], f"collaboration_contract/{index} claim digest does not match")
    return rebuilt


def _validate_consent(value: object) -> dict[str, bool]:
    _require(type(value) is dict, "consent must be an object")
    keys = (
        "displayed_before_capture",
        "verbatim_export_authorized",
        "derived_export_authorized",
        "ai_handoff_authorized",
    )
    _exact_keys(value, keys, "consent")
    normalized: dict[str, bool] = {}
    for key in keys:
        _require(type(value[key]) is bool, f"consent/{key} must be boolean")
        normalized[key] = value[key]
    _require(all(normalized.values()), "a portable Mirror dossier requires explicit capture and handoff authorization")
    return normalized


def _handoff() -> dict[str, object]:
    return {
        "read_order": [
            "verify_dossier",
            "read_observations",
            "read_signal_packets",
            "read_reflections",
            "apply_collaboration_contract",
            "continue_as_descendant",
        ],
        "constraints": [
            "observations_are_records",
            "reflections_are_interpretations",
            "forge_verdict_is_independent",
            "parent_history_is_append_only",
            "continuation_requires_a_descendant",
        ],
        "continuation_mode": "DESCENDANT_ONLY",
    }


def _unsigned_dossier(value: Mapping[str, object]) -> dict[str, object]:
    return {key: item for key, item in value.items() if key != "dossier_digest"}


def _validate_dossier(value: object) -> dict[str, object]:
    _require(type(value) is dict, "Mirror dossier must be an object")
    keys = (
        "schema", "dossier_digest", "run_id", "event_chain_head", "counterpart_digest",
        "human_subject_token", "engine_identity_digest", "generation", "parent_dossier_digest",
        "question_set_digest", "consent", "observations", "signal_packets", "reflections",
        "collaboration_contract", "handoff",
    )
    _exact_keys(value, keys, "Mirror dossier")
    _require(value["schema"] == _SCHEMA, "Mirror dossier schema does not match")
    dossier_digest = _digest(value["dossier_digest"], "dossier_digest")
    run_id = _digest(value["run_id"], "run_id")
    event_head = _digest(value["event_chain_head"], "event_chain_head")
    counterpart = _digest(value["counterpart_digest"], "counterpart_digest")
    human = _digest(value["human_subject_token"], "human_subject_token")
    engine = _digest(value["engine_identity_digest"], "engine_identity_digest")
    generation = _bounded_integer(value["generation"], "generation")
    parent = value["parent_dossier_digest"]
    if generation == 0:
        _require(parent is None, "generation-zero Mirror dossier cannot name a parent")
    else:
        parent = _digest(parent, "parent_dossier_digest")
    _require(value["question_set_digest"] == MIRROR_QUESTION_SET_DIGEST, "Mirror question set digest does not match")
    consent = _validate_consent(value["consent"])

    raw_observations = value["observations"]
    _require(type(raw_observations) is list and len(raw_observations) == 7, "Mirror dossier requires all seven room observations")
    observations = [_validate_observation(item, index) for index, item in enumerate(raw_observations, start=1)]
    observation_ids = {item["observation_id"] for item in observations}

    raw_signals = value["signal_packets"]
    _require(type(raw_signals) is list and bool(raw_signals), "Mirror dossier requires at least one engine signal packet")
    signals = [_validate_signal_packet(item, index, observation_ids, engine) for index, item in enumerate(raw_signals)]

    raw_reflections = value["reflections"]
    _require(type(raw_reflections) is list and len(raw_reflections) == 7, "Mirror dossier requires one four-layer reflection per room")
    reflections = [_validate_reflection(item, observations[index]) for index, item in enumerate(raw_reflections)]

    raw_claims = value["collaboration_contract"]
    _require(type(raw_claims) is list and bool(raw_claims), "Mirror dossier requires a nonempty collaboration contract")
    known_refs = observation_ids | {item["packet_id"] for item in signals} | {item["reflection_id"] for item in reflections}
    claims = [_validate_collaboration_claim(item, index, known_refs) for index, item in enumerate(raw_claims)]
    claim_ids = [item["claim_id"] for item in claims]
    _require(len(claim_ids) == len(set(claim_ids)), "collaboration contract repeats a claim id")
    _require(value["handoff"] == _handoff(), "Mirror handoff protocol changed")

    normalized = {
        "schema": _SCHEMA,
        "dossier_digest": dossier_digest,
        "run_id": run_id,
        "event_chain_head": event_head,
        "counterpart_digest": counterpart,
        "human_subject_token": human,
        "engine_identity_digest": engine,
        "generation": generation,
        "parent_dossier_digest": parent,
        "question_set_digest": MIRROR_QUESTION_SET_DIGEST,
        "consent": consent,
        "observations": observations,
        "signal_packets": signals,
        "reflections": reflections,
        "collaboration_contract": claims,
        "handoff": _handoff(),
    }
    _require(dossier_digest == contract_digest(_DOSSIER_KIND, _unsigned_dossier(normalized)), "Mirror dossier digest does not match")
    return normalized


def build_mirror_dossier(
    *,
    run_id: str,
    event_chain_head: str,
    counterpart_digest: str,
    human_subject_token: str,
    engine_identity_digest: str,
    generation: int,
    parent_dossier_digest: str | None,
    consent: Mapping[str, bool],
    observations: Sequence[Mapping[str, object]],
    signal_packets: Sequence[Mapping[str, object]],
    reflections: Sequence[Mapping[str, object]],
    collaboration_contract: Sequence[Mapping[str, object]],
) -> dict[str, object]:
    """Compile the complete seven-room Mirror handoff as one canonical identity."""

    unsigned = {
        "schema": _SCHEMA,
        "run_id": _digest(run_id, "run_id"),
        "event_chain_head": _digest(event_chain_head, "event_chain_head"),
        "counterpart_digest": _digest(counterpart_digest, "counterpart_digest"),
        "human_subject_token": _digest(human_subject_token, "human_subject_token"),
        "engine_identity_digest": _digest(engine_identity_digest, "engine_identity_digest"),
        "generation": _bounded_integer(generation, "generation"),
        "parent_dossier_digest": parent_dossier_digest,
        "question_set_digest": MIRROR_QUESTION_SET_DIGEST,
        "consent": dict(consent),
        "observations": [dict(item) for item in observations],
        "signal_packets": [dict(item) for item in signal_packets],
        "reflections": [dict(item) for item in reflections],
        "collaboration_contract": [dict(item) for item in collaboration_contract],
        "handoff": _handoff(),
    }
    compiled = {**unsigned, "dossier_digest": contract_digest(_DOSSIER_KIND, unsigned)}
    return _validate_dossier(compiled)


@dataclass(frozen=True, slots=True)
class MirrorDossierVerification:
    verified: bool
    dossier_digest: str | None
    errors: tuple[str, ...]


def verify_mirror_dossier(value: object) -> MirrorDossierVerification:
    """Verify canonical identity and every inner observation/reflection binding."""

    try:
        if type(value) in (bytes, str):
            parsed = strict_json_loads(value)
            if type(value) is bytes:
                _require(canonical_json_bytes(parsed) == value, "Mirror dossier bytes are not canonical JSON")
            value = parsed
        normalized = _validate_dossier(value)
        return MirrorDossierVerification(True, normalized["dossier_digest"], ())
    except (MirrorDossierError, ValueError, TypeError) as exc:
        return MirrorDossierVerification(False, None, (str(exc),))


__all__ = [
    "MIRROR_DYAD_ROOMS",
    "MIRROR_QUESTION_SET_DIGEST",
    "MirrorDossierError",
    "MirrorDossierVerification",
    "MirrorDyadRoom",
    "build_collaboration_claim",
    "build_mirror_dossier",
    "build_mirror_observation",
    "build_mirror_reflection",
    "build_mirror_signal_packet",
    "verify_mirror_dossier",
]
