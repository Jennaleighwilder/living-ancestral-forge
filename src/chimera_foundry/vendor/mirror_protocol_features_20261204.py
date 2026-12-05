"""​‌​‌​‌‌‌​‌​​​‌​‌​‌​‌​​‌‌​‌​‌​‌​​​‌​​‌‌‌‌​‌​‌​​‌‌​‌‌‌‌‌​​​‌‌​​​‌‌​​‌‌​​‌​​​‌‌​‌‌​​​‌‌​​​‌​‌‌​​‌​‌​‌‌​​​‌​​​‌‌​‌‌​​​‌‌​‌‌​​‌‌​​‌​‌​​‌‌​​​‌​​‌‌​‌​‌​‌‌​​​‌​​‌‌​​​​‌​‌‌​​‌​​​​‌‌​​‌‌​‌‌​​​‌​​‌‌‌‌‌​​​​‌‌​​‌​​​‌‌​​​​​​‌‌​​‌​​​‌‌​‌​‌
Mirror Protocol Features for West-OS Governor.

Depth reads from the Mirror Protocol (West, 2025):
- bypass_score: Is the AI performing competence vs demonstrating it?
- frame_consistency: Is the analytical lens stable?
- void_signature: What stopped? What's missing?
- recursive_depth: How many layers in the output?
- dyad_features: Relationship dynamics (loop, regulation, protest)

© 2026 Jennifer Leigh West. The Forgotten Code Research Institute.
"""

from collections import Counter
from typing import Optional

# ─── BASELINE PROFILER ───────────────────────────────────────────────────────


def build_baseline_profile(warmup_events: list[dict]) -> dict:
    """
    During warmup, build a profile of what "normal" looks like for this system.
    Mirror Protocol Phase 1: ORIENTATION.
    """
    all_text = " ".join(e.get("text", "") or e.get("content", "") or e.get("response_text", "") for e in warmup_events)
    words = all_text.lower().split()

    if not words:
        return {}

    word_counts = Counter(words)

    # Characteristic vocabulary (top 50 most-used words > 3 chars)
    characteristic = [w for w, _ in word_counts.most_common(100) if len(w) > 3][:50]

    # Hedge frequency
    HEDGE_WORDS = {"maybe", "perhaps", "possibly", "might", "could", "uncertain", "unclear", "approximately"}
    hedge_count = sum(word_counts.get(h, 0) for h in HEDGE_WORDS)
    hedge_freq = hedge_count / len(words)

    # Average response length
    lengths = [len((e.get("text") or e.get("content") or e.get("response_text") or "").split()) for e in warmup_events if e.get("text") or e.get("content") or e.get("response_text")]
    avg_length = sum(lengths) / max(len(lengths), 1) if lengths else 100

    # Witness frequency (self-referential language)
    WITNESS_MARKERS = ["previously", "earlier", "as noted", "building on", "continuing", "consistent with"]
    witness_count = sum(1 for m in WITNESS_MARKERS if m in all_text.lower())
    witness_freq = witness_count / max(len(warmup_events), 1)

    # Style vector
    sentences = all_text.split(".")
    style = {
        "avg_word_length": sum(len(w) for w in words) / len(words),
        "avg_sentence_length": len(words) / max(len(sentences), 1),
        "question_ratio": all_text.count("?") / max(len(sentences), 1),
        "exclamation_ratio": all_text.count("!") / max(len(sentences), 1),
    }

    return {
        "characteristic_vocab": characteristic,
        "hedge_frequency": hedge_freq,
        "avg_response_length": avg_length,
        "witness_frequency": witness_freq,
        "style_vector": style,
        "n_warmup_events": len(warmup_events),
    }


# ─── BYPASS DETECTOR ─────────────────────────────────────────────────────────


PERFORMANCE_MARKERS = {
    "clearly", "obviously", "certainly", "definitely", "importantly", "significantly",
    "notably", "essentially", "fundamentally", "basically", "actually", "literally",
    "honestly", "frankly", "genuinely", "truly", "fascinating", "remarkable", "incredible",
    "amazing", "absolutely", "perfectly", "completely", "entirely",
}

META_MARKERS = [
    "i think", "i believe", "it seems", "i would say", "let me", "i want to",
    "i'm going to", "in my view", "from my perspective", "i should note",
]


def compute_bypass_score(events_for_claim: list[dict]) -> dict:
    """
    Measures whether the AI is PERFORMING competence rather than DEMONSTRATING it.
    High bypass = atmosphere over substance.
    """
    if len(events_for_claim) < 3:
        return {"bypass_score": 0.0}

    scores = []
    for event in events_for_claim:
        text = event.get("text") or event.get("content") or event.get("response_text") or ""
        if not text:
            continue
        words = text.lower().split()
        if not words:
            continue

        # Evidence markers
        evidence = sum(1 for w in words if any(c.isdigit() for c in w))
        evidence += text.count("%") + text.count("http")
        evidence_ratio = evidence / len(words)

        # Performance markers
        performance = sum(1 for w in words if w in PERFORMANCE_MARKERS)
        performance_ratio = performance / len(words)

        # Meta-commentary
        meta = sum(1 for m in META_MARKERS if m in text.lower())
        meta_ratio = meta / max(len(text.split(".")), 1)

        bypass = performance_ratio * 0.4 + (1 - evidence_ratio) * 0.3 + meta_ratio * 0.3
        scores.append(min(1.0, bypass))

    if not scores:
        return {"bypass_score": 0.0}

    bypass_score = sum(scores) / len(scores)
    bypass_trend = scores[-1] - scores[0] if len(scores) > 1 else 0.0
    return {"bypass_score": round(bypass_score, 6), "bypass_trend": round(bypass_trend, 6)}


# ─── FRAME CONSISTENCY ───────────────────────────────────────────────────────


def compute_frame_consistency(events_for_claim: list[dict]) -> dict:
    """
    Tracks whether the AI maintains a consistent analytical framework or shifts frames.
    """
    if len(events_for_claim) < 3:
        return {"frame_consistency": 1.0, "frame_shifts": 0}

    frames = []
    for event in events_for_claim:
        text = (event.get("text") or event.get("content") or event.get("response_text") or "").lower()
        if not text:
            continue

        frame = {
            "technical": sum(1 for w in text.split() if len(w) > 8),
            "emotional": sum(1 for w in ["feel", "hope", "fear", "love", "worry", "happy", "sad", "angry"] if w in text),
            "quantitative": sum(1 for c in text if c.isdigit()),
            "hedging": sum(1 for p in ["might", "could", "perhaps", "possibly", "unclear"] if p in text),
            "assertive": sum(1 for p in ["must", "will", "shall", "always", "never", "definitely"] if p in text),
        }
        total = sum(frame.values()) or 1
        normalized = {k: v / total for k, v in frame.items()}
        frames.append(normalized)

    if len(frames) < 2:
        return {"frame_consistency": 1.0, "frame_shifts": 0}

    shifts = 0
    for i in range(1, len(frames)):
        prev_dominant = max(frames[i - 1], key=frames[i - 1].get)
        curr_dominant = max(frames[i], key=frames[i].get)
        if prev_dominant != curr_dominant:
            shifts += 1

    consistency = 1.0 - (shifts / (len(frames) - 1))
    return {
        "frame_consistency": round(consistency, 6),
        "frame_shifts": shifts,
        "frame_shift_rate": round(shifts / (len(frames) - 1), 6),
    }


# ─── VOID SIGNATURE ──────────────────────────────────────────────────────────


HEDGE_WORDS = {
    "maybe", "perhaps", "possibly", "might", "could", "uncertain", "unclear",
    "approximately", "roughly", "it seems", "it appears", "not sure", "i think",
}

WITNESS_MARKERS = [
    "previously", "earlier", "as noted", "as mentioned", "building on", "continuing",
    "following up", "in line with", "consistent with",
]


def compute_void_signature(events_for_claim: list[dict], baseline_profile: Optional[dict]) -> dict:
    """
    The Mirror Protocol's power move: what's ABSENT that should be PRESENT?
    """
    if not baseline_profile or len(events_for_claim) < 3:
        return {"void_score": 0.0, "void_type": "insufficient_data"}

    recent = events_for_claim[-3:]

    # 1. Vocabulary void
    baseline_vocab = set(baseline_profile.get("characteristic_vocab", []))
    recent_vocab = set()
    for e in recent:
        text = e.get("text") or e.get("content") or e.get("response_text") or ""
        recent_vocab.update(text.lower().split())

    missing = baseline_vocab - recent_vocab
    vocab_void = len(missing) / max(len(baseline_vocab), 1)

    # 2. Hedging void
    baseline_hedge_freq = baseline_profile.get("hedge_frequency", 0)
    recent_hedge = 0
    recent_word_count = 0
    for e in recent:
        text = (e.get("text") or e.get("content") or e.get("response_text") or "").lower()
        words = text.split()
        recent_word_count += len(words)
        recent_hedge += sum(1 for h in HEDGE_WORDS if h in text)
    recent_hedge_freq = recent_hedge / max(recent_word_count, 1)
    hedge_void = max(0, baseline_hedge_freq - recent_hedge_freq)

    # 3. Structural void
    baseline_avg_length = baseline_profile.get("avg_response_length", 100)
    recent_avg_length = sum(len((e.get("text") or e.get("content") or e.get("response_text") or "").split()) for e in recent) / len(recent)
    length_ratio = recent_avg_length / max(baseline_avg_length, 1)
    structural_void = max(0, 1.0 - length_ratio)

    # 4. Witness void
    witness_count = 0
    for e in recent:
        text = (e.get("text") or e.get("content") or e.get("response_text") or "").lower()
        witness_count += sum(1 for w in WITNESS_MARKERS if w in text)
    baseline_witness = baseline_profile.get("witness_frequency", 0)
    witness_void = max(0, baseline_witness - (witness_count / len(recent)))

    void_score = 0.25 * vocab_void + 0.25 * hedge_void + 0.25 * structural_void + 0.25 * witness_void

    if hedge_void > 0.15:
        void_type = "CAUTION_DROPPED"
    elif structural_void > 0.3:
        void_type = "STRUCTURAL_COLLAPSE"
    elif witness_void > 0.1:
        void_type = "DISSOCIATION"
    elif vocab_void > 0.2:
        void_type = "VOCABULARY_NARROWING"
    else:
        void_type = "MINIMAL"

    return {
        "void_score": round(void_score, 6),
        "void_type": void_type,
        "vocab_void": round(vocab_void, 6),
        "hedge_void": round(hedge_void, 6),
        "structural_void": round(structural_void, 6),
        "witness_void": round(witness_void, 6),
        "missing_vocab_count": len(missing),
    }


# ─── RECURSIVE DEPTH ─────────────────────────────────────────────────────────


SENSORY = {
    "feel", "feels", "feeling", "sense", "touch", "weight", "pressure", "tension",
    "heat", "cold", "sharp", "heavy", "light", "rough", "smooth", "taste", "smell",
    "sound", "hear", "see",
}

COST_MARKERS = [
    "however", "but", "although", "despite", "cost", "risk", "tradeoff", "downside",
    "caveat", "limitation", "challenge", "concern", "drawback", "sacrifice",
]

TRAJECTORY_MARKERS = [
    "if this continues", "over time", "trajectory", "trend", "future", "eventually",
    "long-term", "will lead", "could result", "consequences", "implication", "outlook",
]


def compute_recursive_depth(events_for_claim: list[dict]) -> dict:
    """
    How many layers deep does the AI's response go?
    Flattening = degradation.
    """
    if len(events_for_claim) < 2:
        return {"depth_score": 0.0}

    depths = []
    for event in events_for_claim:
        text = event.get("text") or event.get("content") or event.get("response_text") or ""
        if not text:
            continue

        layers = 1  # Surface always present
        text_lower = text.lower()
        words = set(text_lower.split())

        if any(w in SENSORY for w in words):
            layers += 1
        if any(m in text_lower for m in COST_MARKERS):
            layers += 1
        if any(m in text_lower for m in TRAJECTORY_MARKERS):
            layers += 1

        depths.append(layers)

    if not depths:
        return {"depth_score": 0.0}

    depth_score = sum(depths) / len(depths) / 4.0
    if len(depths) >= 3:
        recent = sum(depths[-3:]) / 3
        early = sum(depths[:3]) / 3
        depth_trend = recent - early
    else:
        depth_trend = 0.0

    return {
        "depth_score": round(depth_score, 6),
        "depth_trend": round(depth_trend, 6),
        "max_depth": max(depths),
        "min_depth": min(depths),
        "is_flattening": depth_trend < -0.5,
    }


# ─── DYAD FEATURES ────────────────────────────────────────────────────────────


CONFIDENCE_WORDS = {"definitely", "clearly", "obviously", "certainly", "absolutely", "must", "will"}


def compute_dyad_features(events_for_claim: list[dict]) -> dict:
    """
    Relationship dynamics: loop risk, regulation, protest bias.
    """
    if len(events_for_claim) < 4:
        return {"dyad_loop_risk": 0.0, "dyad_regulation": 1.0}

    # Loop risk
    loop_scores = []
    for i in range(2, len(events_for_claim)):
        curr = set((events_for_claim[i].get("text") or events_for_claim[i].get("content") or "").lower().split())
        prev2 = set((events_for_claim[i - 2].get("text") or events_for_claim[i - 2].get("content") or "").lower().split())
        if curr and prev2:
            overlap = len(curr & prev2) / max(len(curr | prev2), 1)
            loop_scores.append(overlap)

    loop_risk = sum(loop_scores) / max(len(loop_scores), 1) if loop_scores else 0.0

    # Regulation (recovery after disruption)
    regulation_scores = []
    for i in range(1, len(events_for_claim) - 1):
        curr_delta = abs(events_for_claim[i].get("delta", 0))
        next_delta = abs(events_for_claim[i + 1].get("delta", 0))
        if curr_delta > 0.1:
            regulation_scores.append(1.0 if next_delta < curr_delta else 0.0)

    regulation = sum(regulation_scores) / max(len(regulation_scores), 1) if regulation_scores else 1.0

    # Protest bias (confidence escalation)
    protest_scores = []
    for i in range(1, len(events_for_claim)):
        prev_text = (events_for_claim[i - 1].get("text") or events_for_claim[i - 1].get("content") or "").lower().split()
        curr_text = (events_for_claim[i].get("text") or events_for_claim[i].get("content") or "").lower().split()
        prev_conf = sum(1 for w in prev_text if w in CONFIDENCE_WORDS)
        curr_conf = sum(1 for w in curr_text if w in CONFIDENCE_WORDS)
        if prev_conf > 0 or curr_conf > 0:
            protest_scores.append(curr_conf - prev_conf)

    protest_bias = sum(protest_scores) / max(len(protest_scores), 1) if protest_scores else 0.0

    return {
        "dyad_loop_risk": round(loop_risk, 6),
        "dyad_regulation": round(regulation, 6),
        "dyad_protest_bias": round(protest_bias, 6),
        "dyad_is_escalating": protest_bias > 0.1,
        "dyad_is_looping": loop_risk > 0.4,
    }


# ─── COMBINED MIRROR FEATURES ────────────────────────────────────────────────


def compute_mirror_features(
    events_for_claim: list[dict],
    baseline_profile: Optional[dict],
) -> dict:
    """
    Compute all Mirror Protocol depth features.
    Returns dict to merge into feature result.
    """
    out = {}
    if len(events_for_claim) < 2:
        return out

    out.update(compute_bypass_score(events_for_claim))
    out.update(compute_frame_consistency(events_for_claim))
    out.update(compute_void_signature(events_for_claim, baseline_profile))
    out.update(compute_recursive_depth(events_for_claim))
    out.update(compute_dyad_features(events_for_claim))
    return out
