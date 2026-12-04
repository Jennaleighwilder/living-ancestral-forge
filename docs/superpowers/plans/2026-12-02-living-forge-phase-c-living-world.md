# Living Ancestral Forge Phase C — Living World Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bind original stop-motion creatures, seven code-bound room songs, Jennifer's artwork-derived flora finale, and an event-controlled orchestral opus to verified Forge events while preserving the complete media-free research path.

**Architecture:** Treat world state as a pure projection of verified events and motion/audio as disposable renderers keyed by the Phase A cue map. A seven-movement score registry binds each proof room's research verb and leitmotifs to allowed event/cue IDs; the seventh movement releases artwork-derived flora and the portable-gift opus only from a fully verified final proof selector. Every asset carries a source receipt and registered start/end state; the room unlocks before playback and lands on the same authoritative state whether a cue completes, is skipped, is reduced to stills, or fails.

**Tech Stack:** TypeScript/React, CSS/SVG/Canvas projection layers, authored PNG/WebP frame atlases, MP4/WebM linked films, Web Audio, ffprobe/ffmpeg for validation/export only, JSON asset receipts, Vitest/Playwright visual and behavioral fixtures.

**Spec:** `docs/superpowers/specs/2026-12-02-living-ancestral-forge-design.md`

## Global Constraints

- Preserve every master-plan constraint and Phase B's media-free acceptance.
- Runtime motion is presentation-only and cannot dispatch domain events, lifecycle changes, admission states, lineage edges, or shell unlocks.
- Launch masters are photographed practical miniatures; individually authored cut-paper frames are limited to declared overlays/variants.
- No generated motion, automated in-betweening, interpolation, stop-motion filter, or generated morph enters `web/public/media`.
- A cue starts only from a chain-verified event and registered cue-map version; skip/reduced-motion/failure land on the same persistent end state.
- Individual clip variants are at most 8 MB; only current and next cues may preload.
- Jennifer supplies or approves the final song master plus separated event stems/one-shots; temporary timing stems cannot become launch assets.
- Each of the seven proof rooms has one authored song/movement whose score contract names the room, research verb, event/cue allowlist, motif versions, stems, fallbacks, and evidence references.
- The Portable Gift Forge finale derives its flora from Jennifer's supplied artwork with source hashes and frame custody; it begins only after final proof verification and cannot conceal a withheld layer.
- The seventh movement is a full orchestral culmination in which the previous six room motifs return in causal order; invalid or withheld proofs keep their registered motif/instrument layers absent.
- An individual visitor gift completes from machine verification of its own manifest, receipt/event chains, source/cue closure, and replay checksum; the launch-level two-model cold-AI evaluation is not a per-run gate.
- Candidate-specific returning layers retain both `event_id` and `child_id`; the selected SCAR creature never borrows another candidate's GOLD motif, visual mark, lyric claim, or lineage thread.
- Each final proof owns one modular authored flora and orchestral layer, so a failed obligation withholds its identifiable layer without requiring every failure combination to be pre-rendered.

## Review Focus

- Cue's first/last frame does not match registered world states: reject the asset at build time; Tasks 1 and 3 test this.
- Playback completes late after selection or run changed: discard the stale renderer callback; Task 3 tests this.
- Reduced motion, autoplay denial, muted audio, missing codec, or failed media request: keep exact research state and accessible event sentence; Tasks 3–5 test this.
- Creature identity drifts across cue, still, evidence, or run: registry validation rejects mismatched family/status markings; Task 2 tests this.
- Audio analyser or timeline tries to advance a shell: architecture tests reject any media-to-domain dependency; Task 4 tests this.
- A room movement responds to an unregistered event, leaks a held-out value, or loses its motif meaning: score-contract tests reject it; Task 4 tests this.
- The flora field, gift assembly, or full orchestral resolution appears before manifest/receipt/event/source/replay verification: final-selector tests reject the success presentation; Tasks 3–5 test this.

---

### Task 1: Motion Contracts, Asset Receipts, and Build-Time Validator

**Files:**
- Create: `media-production/README.md`
- Create: `media-production/contracts/motion-contract.schema.json`
- Create: `media-production/contracts/asset-receipt.schema.json`
- Create: `media-production/contracts/initial-cues.json`
- Create: `media-production/contracts/artwork-source-manifest.schema.json`
- Create: `media-production/contracts/finale-proof-layers.json`
- Create: `scripts/validate_media_assets.mjs`
- Create: `web/src/lib/media/asset-schema.ts`
- Create: `web/src/lib/media/asset-schema.test.ts`
- Create: `.gitattributes`

**Interfaces:**
- Consumes: Phase A `CueMapV1` and Phase B world-state identifiers.
- Produces: `MotionContractV1`, `AssetReceiptV1`, `ArtworkSourceManifestV1`, `FinaleProofLayerV1`, `MediaAssetV1`, `npm run media:verify`, and Git LFS rules for raw/source media when needed.

- [ ] **Step 1: Write failing receipt tests**

Require cue ID, event type, actor, beginning/irreversible/end states, frame count, fps, safe cuts, dope sheet, capture method, camera/exposure/lighting fields, individual source-frame hashes, export hashes, dimensions, byte count, codec, licenses, and evidence mapping. Require final flora layers for manifest, receipt/event chain, source closure, cue closure, and replay, with candidate-specific layers carrying both event and child IDs. Reject generated/interpolated/filter production methods and endpoint mismatch.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- asset-schema.test.ts`
Expected: schemas/validator absent.

- [ ] **Step 3: Implement schemas, validator, and twelve initial motion contracts**

Register nursery waking, twin inspection, public approach, case pass, SCAR, hidden-key burn, rollback, PREPARED, ABORTED, COMMITTED/lineage, artwork-derived flora/portable-gift assembly, and inherited-memory cues. The flora/gift motion contract includes distinct germination, full-field, artifact-assembly, and completed-gift safe cuts.

- [ ] **Step 4: Run GREEN with valid and deliberately invalid fixtures**

Run: `cd web && npm test -- asset-schema.test.ts && npm run media:verify -- --fixtures`
Expected: valid authored fixture passes; missing source hash, oversized clip, automated method, unregistered cue, and endpoint mismatch fail.

- [ ] **Step 5: Commit**

Commit: `feat: define authored motion custody contracts`

### Task 2: Deterministic World and Creature Projection

**Files:**
- Create: `web/src/lib/world/world-state.ts`
- Create: `web/src/lib/world/project-event.ts`
- Create: `web/src/lib/world/creature-registry.ts`
- Create: `web/src/lib/world/world-state.test.ts`
- Create: `web/src/components/world/WorldStage.tsx`
- Create: `web/src/components/world/Creature.tsx`
- Create: `web/src/components/world/CustodianBeetles.tsx`
- Create: `web/src/components/world/ScribeMoth.tsx`
- Create: `web/src/components/world/HiddenGateWarden.tsx`
- Create: `web/src/components/world/Threadkeeper.tsx`

**Interfaces:**
- Consumes: Phase B verified event sequence.
- Produces: `WorldProjection`, `CreatureProjection`, `projectVerifiedEvent(world, event)`, and stable family/status anatomy tokens.

- [ ] **Step 1: Write failing projection tests**

Assert deterministic replay, stable candidate markings by mutation family, CANDIDATE/SCAR/GOLD appearance rules, SCAR permanence, no creature death, beetle ownership of rollback, moth PREPARED/COMMITTED/ABORTED positions, one-use warden key, and threadkeeper connection only after lineage edge.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- world-state.test.ts`
Expected: world modules absent.

- [ ] **Step 3: Implement the pure projection and semantic actors**

DOM/SVG renderers receive the projection and callbacks for selection only; they receive no dispatch capable of changing run authority.

- [ ] **Step 4: Run GREEN and event-replay checksum comparison**

Run: `cd web && npm test -- world-state.test.ts`
Expected: browser final world checksum equals Phase A `ReplayStateV1` checksum for seed 33 and injected failure fixtures.

- [ ] **Step 5: Commit**

Commit: `feat: project verified runs into living actors`

### Task 3: Frame-Atlas Player and Room-Opening Choreography

**Files:**
- Create: `web/src/lib/media/cue-registry.ts`
- Create: `web/src/lib/media/playback-machine.ts`
- Create: `web/src/components/media/FrameAtlasPlayer.tsx`
- Create: `web/src/components/media/LinkedFilm.tsx`
- Create: `web/src/components/room/ShellAperture.tsx`
- Create: `web/src/components/room/UnlockTransition.tsx`
- Create: `web/src/lib/media/playback-machine.test.ts`
- Create: `web/e2e/shell-unlocks.spec.ts`

**Interfaces:**
- Consumes: verified terminal shell event, `MediaCueRegistry`, and authoritative `WorldProjection` before/end state.
- Produces: `PlaybackState`, `beginCue`, `skipCue`, `failCue`, `reduceCue`, and the seamless room-open/film/next-room transition.

- [ ] **Step 1: Write failing playback tests**

Assert exact choreography order: terminal event → proof selector → real room unlock → cue → registered end state → next-room focus with selected event retained. Assert unlock occurs without awaiting media; skip/reduced/failure converge on the same end state; stale callbacks are ignored; rollback uses authored restoration frames rather than arbitrary reverse playback.

For the Portable Gift Forge, assert manifest sealed → receipt/event/source/cue/replay proof selector → authoritative final room → flora germination → full field → artifact assembly → verified gift end state. Corrupt each proof independently and require its identifiable flora layer to stay incomplete while other valid layers remain present; never show the completed bloom. A visitor bundle that passes the machine selector may complete without rerunning the launch-level two-model cold-AI evaluation.

Assert selected-candidate choreography and specimen-wide finale remain distinct: a selected SCAR creature retains its scarred motif/mark while a different GOLD child's returning layer remains separately keyed by its own event and child IDs.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- playback-machine.test.ts && npm run test:e2e -- shell-unlocks`
Expected: player/choreography modules are absent.

- [ ] **Step 3: Implement frame atlas and aperture transition**

Prefer atlas control for in-world synchronization; linked MP4/WebM is supplementary viewing. Reduced motion uses the receipt's three authored stills.

- [ ] **Step 4: Run GREEN with media present, skipped, missing, corrupt, and reduced**

Run: `cd web && npm test -- playback-machine.test.ts && npm run test:e2e -- shell-unlocks`
Expected: every variant reaches the identical verified room state and keeps Trace/Evidence focused on the causative event.

- [ ] **Step 5: Commit**

Commit: `feat: bind room openings to authored event cues`

### Task 4: Event-Controlled Score and Shared Media Bus

**Files:**
- Create: `web/src/lib/audio/media-bus.ts`
- Create: `web/src/lib/audio/score-state.ts`
- Create: `web/src/lib/audio/analyser-texture.ts`
- Create: `web/src/lib/audio/room-movement-registry.ts`
- Create: `web/src/lib/audio/motif-provenance.ts`
- Create: `web/src/components/audio/AudioControls.tsx`
- Create: `web/src/lib/audio/media-bus.test.ts`
- Create: `media-production/audio/README.md`
- Create: `media-production/audio/score-contract.json`
- Create: `media-production/audio/seven-room-score.json`
- Create: `docs/production/seven-room-songbook.md`

**Interfaces:**
- Consumes: verified event type, presentation time, approved song master/stems, user mute/autoplay state.
- Produces: `ScoreState`, `MediaBus`, `RoomMovementRegistry`, `MotifProvenance`, `SongBriefV1`, the seven-room songwriting book, event accent scheduling, and bounded analyser texture values.

- [ ] **Step 1: Write failing audio tests**

Assert exactly seven room movements and seven songwriting briefs; exact room/research-verb/event/cue ownership; each brief's evidence-permitted and withheld lyric boundaries; birth motif; SCAR detune/removal; rollback authored reverse fragment; COMMITTED GOLD full interval; lineage inheritance variant; hidden-gate music limited to commitment/pack/access/aggregate fields; mute/autoplay denial; run change cancellation; and analyser values unable to dispatch run actions. Assert every returning finale motif resolves to its originating room/event contract, candidate-specific layers carry their child ID, SCAR never borrows GOLD, each failed final proof withholds only its registered layer, and no audio change is orphaned from evidence.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- media-bus.test.ts`
Expected: audio modules absent.

- [ ] **Step 3: Implement event-owned score state and presentation-only analyser**

Write the seven-room songwriting book from the actual Phase A event contracts and Phase B shell selectors before requesting final masters. Each brief gives Jennifer the research action, code/event cues, emotional turn, lyric imagery, permitted/withheld claims, inherited motifs, stem deliverables, and handoff into the next room. Use temporary clearly watermarked timing stems until approved masters/stems arrive; build rejects temporary media in launch mode. Implement the seven-song cycle as independent room masters plus registered stems/one-shots and shared motif IDs. The seventh movement schedules orchestral layers only when the final proof selector releases their corresponding manifest, receipt/event chain, source closure, cue closure, and replay-checksum gates.

- [ ] **Step 4: Run GREEN with audio enabled, muted, and denied**

Run: `cd web && npm test -- media-bus.test.ts`
Expected: identical event/world/replay checksums across all modes.

- [ ] **Step 5: Commit**

Commit: `feat: add event-controlled forge score`

### Task 5: Authored Asset Ingest, Accessibility, Performance, and Phase Gate

**Files:**
- Create: `scripts/build_frame_atlases.mjs`
- Create: `scripts/check_media_budget.mjs`
- Create: `web/e2e/media-matrix.spec.ts`
- Create: `web/e2e/visual-continuity.spec.ts`
- Create: `web/e2e/audio-motion-accessibility.spec.ts`
- Create: `docs/production/stop-motion-capture-runbook.md`
- Create: `docs/production/flora-finale-dope-sheet.md`
- Create: `docs/production/media-acceptance-log.md`

**Interfaces:**
- Consumes: Jennifer-approved versioned artwork source manifest, approved practical source frames, flora/gift dope sheet, receipts, and all seven room song masters/stems/one-shots.
- Produces: verified runtime atlases/clips/posters, acceptance log, and media/no-media equivalence receipts.

- [ ] **Step 1: Add failing launch-asset checks**

Require all twelve cue contracts, seven score contracts, Jennifer approval plus exact artwork source paths/hashes/transformation notes, flora germination/full-field/gift-assembly/completed-gift safe cuts, five modular proof layers, source-frame hashes, practical/authored production declaration, registered endpoints, poster/reduced stills, supported codecs, 8 MB cap, lazy loading, current+next preload only, accessible event text, causal motif provenance, and rejection of temporary audio in launch mode. Capture cannot begin without the approved artwork source manifest.

- [ ] **Step 2: Capture/author and ingest one cue at a time**

For each cue, follow the runbook: motion contract, dope sheet, puppet/paper source, locked capture, endpoint review, atlas/export, receipt, validator, browser test, commit. Do not batch unverified clips.

- [ ] **Step 3: Run visual continuity and accessibility matrices**

Run: `cd web && npm run test:e2e -- media-matrix visual-continuity audio-motion-accessibility`
Expected: normal, skip, reduced motion, video absent, one codec absent, slow network, muted, autoplay denied, keyboard, and screen-reader modes preserve the registered end state.

Also corrupt each final proof in turn and require the completed flora field, gift assembly, and full orchestral resolution to remain withheld while the raw failed evidence stays reachable.

- [ ] **Step 4: Run the complete Phase C gate**

Run:

```sh
PYTHONPATH=src python3 -m unittest discover -s tests -v
cd web
npm test
npm run typecheck
npm run build
npm run media:verify
npm run test:e2e -- media-matrix visual-continuity audio-motion-accessibility shell-unlocks
```

Then run the Phase B media-free flow with all runtime media unavailable. Expected: initial-transfer/lazy-load budgets pass and research/domain checksums remain identical.

- [ ] **Step 5: Commit**

Commit: `feat: complete authored living forge world`

## Self-Review Record

- Spec coverage: creature grammar, practical production pipeline, runtime authority, twelve initial cues, seven code-bound room songs, shared motif provenance, Jennifer-artwork flora/gift finale, orchestral culmination, shell choreography, accessibility, media failure, and budgets are covered.
- Step scan: custody, world state, playback, audio, and final asset ingest are separately rejectable and testable.
- Type consistency: Phase A cue IDs and Phase B verified events feed `WorldProjection`, `MediaCueRegistry`, and `MediaBus`; no media interface returns domain state.
- Review focus: endpoint mismatch, stale playback, fallback paths, identity drift, audio authority violations, orphan motif changes, hidden-value leakage into music, and premature completed-bloom/opus presentation have owning tests.
- Proportion: the plan fixes receipts, interfaces, checks, and production sequence without pretending code can manufacture authored stop motion.
