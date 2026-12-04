# Living Ancestral Forge Master Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the approved Living Ancestral Forge as an evidence-bound research instrument whose authored rooms, creatures, films, sound, traces, experiments, and portable specimens all project the same immutable run.

**Architecture:** Preserve the Python Forge as the sole domain authority, add optional deterministic observation around it, and compile immutable run bundles consumed by a Next.js instrument. Build in four independently reviewable phases so core parity, evidence handling, authored media, and public operations each have their own acceptance gate.

**Tech Stack:** CPython 3.12 standard library for core and portable verification; SQLite, JSON/JSONL, gzip, SHA-256; Next.js App Router, React, TypeScript, Zod, Vitest, Testing Library, Playwright; Web Audio; authored frame atlases plus MP4/WebM; Vercel Queues, digest-pinned nonpersistent Vercel Sandbox, Marketplace Upstash Redis, private Vercel Blob, and Vercel frontend deployment.

**Spec:** `docs/superpowers/specs/2026-12-02-living-ancestral-forge-design.md`

## Global Constraints

- The existing `ancestral_forge` contracts, hidden verifier, rollback guard, receipt ledger, learning library, and manifest verification remain authoritative.
- Instrumentation enabled and disabled must produce domain-identical V1 reports, receipts, SQLite semantic exports, and admission outcomes.
- Public V1 accepts only an integer seed and narrative focus for the existing two-threshold Boolean state-retention environment; it never accepts visitor code.
- Hidden fixtures stay commitment-only during an active run and are disclosed only inside the sealed completed bundle.
- Only COMMITTED GOLD with a valid lineage edge may render a gold thread or influence a verified lineage prior.
- Films and sound are presentation-only, skippable, removable, and unable to write domain state.
- Final motion is photographed practical stop motion or individually authored cut-paper frames; no generated motion, automated interpolation, or stop-motion filter ships.
- Five persistent linked projections—Room, Trace, Evidence, Experiments, and Specimen—must preserve the selected run, event, creature, and shell.
- Canonical reference seed `33` must preserve report SHA-256 `9df1d91291269cde811caa5785e232184686a47bf3c551f451c50f9d2a222749` and manifest SHA-256 `17a379a725474f3bf25237ac335ce9f9c8bb02267e829dcef5a76e5256d9bc9e` through the V1 compatibility projection.
- Launch study seeds are exactly `1..33` and are governed by `src/ancestral_forge/resources/launch-study-v1.json`.
- Portable verification targets CPython 3.12 on macOS 13+ and Ubuntu 22.04+ with no network or third-party packages.
- Public limits are one active run per browser session, eight global execution workers, a 60-second hard timeout, and 24-hour visitor-artifact retention.
- A failed verifier, event-chain check, manifest check, replay check, or admission check must fail closed and keep raw evidence reachable.
- No user-visible `LIVE`, `VERIFIED`, `GOLD`, or supported-claim label may be inferred from playback, local storage, URL state, or optimistic client code.

## Review Focus

- Event or media delivery arrives duplicated, reordered, truncated, or after reconnect: the client must freeze at the last chain-verified event and reject the fork.
- Hidden fixtures leak into a provisional event, trace line, error, or log: the run must fail and the fixture must remain commitment-only until seal.
- A media asset is absent, corrupt, slow, or skipped: the room must open from verified state with accessible event text and unchanged research output.
- An ABORTED admission or rollback mismatch appears in a sealed run: the cabinet must present a terminal failed specimen and never authoritative GOLD.
- A valid file manifest is paired with semantically laundered events, claims, cue maps, or load paths: the portable verifier must reconstruct relationships and reject it.

## Phase Plans and Gates

1. [Phase A — Observable Engine](2026-12-02-living-forge-phase-a-observable-engine.md) adds events, trace, held-out commitments, replay, run bundles, and V1 parity. Gate: all existing tests pass and seed-33 compatibility projection is byte-identical.
2. [Phase B — Evidence Instrument](2026-12-02-living-forge-phase-b-evidence-instrument.md) adds the local execution bridge, client chain verifier, five linked tabs, shell benches, and evidence-first fallbacks. Gate: a media-free browser can run or replay seed 33, traverse every shell, and download a verified bundle.
3. [Phase C — Living World](2026-12-02-living-forge-phase-c-living-world.md) adds authored creatures, exact room-opening choreography, frame-atlas playback, asset receipts, and event-controlled sound. Gate: removing every media file preserves the Phase B result, while valid media endpoints match persistent world state.
4. [Phase D — Public Launch](2026-12-02-living-forge-phase-d-public-launch.md) adds the preregistered study, ablations, fault campaigns, portable clean-room specimen, production runner, retention, deployment, and launch receipts. Gate: production smoke, clean-room verification, cross-browser accessibility, and the two-model cold-AI protocol pass at the recorded commit.

## Cross-Phase Interfaces

- Phase A produces `DomainEventV1`, `RunBundleV1`, `HeldOutCommitmentV1`, `CueMapV1`, `ReplayStateV1`, `verify_run_bundle(path)`, and the `python3 -m ancestral_forge.cli instrumented-run` / `python3 -m ancestral_forge.parity` commands.
- Phase B consumes only Phase A schemas and artifacts. It produces the `RunTransport` server interface, `VerifiedRunStore` client state machine, five-tab selection context, and media-independent shell renderer.
- Phase C consumes verified event IDs and cue IDs from Phase B. It produces `MediaCueRegistry`, `WorldProjection`, `CreatureProjection`, asset receipts, and deterministic cue end states; it never changes Phase A artifacts.
- Phase D consumes sealed Phase A bundles and Phase B/C acceptance results. It produces study aggregates, claim registers, portable specimens, production run receipts, and deployment receipts.

## Integration Order

- [ ] Implement and review Phase A; do not scaffold the web instrument before the parity gate passes.
- [ ] Implement and review Phase B with all media disabled; do not attach motion to unverified client state.
- [ ] Implement and review Phase C using approved authored assets and receipts; do not substitute generated motion.
- [ ] Implement and review Phase D; do not enable the public feed before the study, clean-room, abuse-limit, and rollback gates pass.
- [ ] Run whole-branch review, full Python/TypeScript/E2E suites, production smoke, source-to-deployment receipt check, and final `git status --porcelain=v2` clean check.

## Acceptance Coverage Map

| Design acceptance | Owning gate |
|---|---|
| legal feed and honest live/replay | Phase B Tasks 3 and 6; Phase D Task 4 |
| every domain consequence embodied | Phase A Tasks 2–3; Phase C Task 2 |
| every executed Forge line inspectable | Phase A Task 4; Phase B Task 5 |
| lateral causality and rollback traversal | Phase A Task 5; Phase B Task 5 |
| portable status verification | Phase A Task 5; Phase D Task 3 |
| supported and unsupported conclusions legible | Phase B Task 5; Phase D Tasks 1 and 6 |
| coherent room rather than dashboard | Phase B Task 4; Phase C Tasks 2–5 |
| multi-seed study, ablations, counterexamples, withholding | Phase D Tasks 1–2 and 6 |
| offline replay and verification | Phase D Task 3 |
| authored creatures perform real events | Phase C Tasks 1–3 |
| each room's local laboratory reverse | Phase B Task 5 |
| film/song disabled with no loss of state or meaning | Phase B Task 6; Phase C Task 5 |
| research invitation appears only after proof | Phase B Task 6 |
| external reviewer traverses, corrupts, reruns, and explains | Phase D Task 6 |

## Self-Review Record

- Spec coverage: Sections 1–10 and 13–14 map to Phases A/B/D; Sections 5–6, 11–12 map to Phase C; Section 15 maps directly to the four phase gates; every acceptance item in Section 17 is assigned to a phase test.
- Step scan: each phase task owns one independently reviewable interface and ends with RED, GREEN, regression, and commit steps.
- Type consistency: Phase A schema names are the only data vocabulary consumed by later phases; Phase B selection context and Phase C cue registry both key on `run_id`, `event_id`, `event_type`, `seq`, and `cue_map_version`.
- Review focus: forked streams, hidden leakage, media absence, failed admission/rollback, and semantic laundering each have an explicit owning test in the phase plans.
- Proportion: this master fixes sequencing and interfaces; implementation details live once in the owning phase plan.
