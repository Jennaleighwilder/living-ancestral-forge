# Living Ancestral Forge Phase B — Evidence Instrument Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a media-independent five-tab web instrument that runs or replays the Forge, verifies every event before rendering it, exposes each shell's research bench, and keeps raw evidence usable through failures.

**Architecture:** A typed `RunTransport` boundary hides local versus production execution. The browser validates Phase A schemas, advances a fail-closed verified-run reducer, and projects one selected event into Room, Trace, Evidence, Experiments, and Specimen without allowing components or URL state to author domain truth.

**Tech Stack:** Next.js App Router at or above patched `16.5.0`, React 19, TypeScript strict mode, Zod 4, Vitest, Testing Library, Playwright, Node child-process adapter for local CPython, SSE/fetch, CSS custom properties and SVG/Canvas only where they carry actual run data.

**Spec:** `docs/superpowers/specs/2026-12-02-living-ancestral-forge-design.md`

## Global Constraints

- Preserve every master-plan constraint and consume only Phase A versioned schemas.
- The browser advances macro state only after schema, run ID, sequence, previous hash, event hash, and cue-map version verify.
- Client lifecycle is exactly `RECEIVED`, `CHAIN_VERIFIED_PROVISIONAL`, `SEALED`, or `REJECTED`.
- Five tabs preserve selected `run_id`, `event_id`, creature, shell, and causal focus.
- Launch benches inspect the selected run read-only; counterfactual or fault actions create a new isolated run ID.
- Meeting conversion is a composed email to configured `Wren@wrentech.net`; V1 stores no visitor contact fields.

## Review Focus

- Direct URL to a nonexistent or wrong-run event: select the nearest verified state and explain the mismatch; Tasks 2 and 4 test this.
- Browser reconnect returns a different head for an already verified sequence: freeze and reject; Tasks 2 and 3 test this.
- Rich panel throws or the bundle contains an unknown event type: retain raw evidence and generic accessible event text; Tasks 4 and 5 test this.
- Hidden detail is requested before seal: show commitment and access count only; Task 5 tests this.
- Email action is opened before a sealed supported result or contains private form data: suppress it; Task 6 tests this.

---

### Task 1: Web Workspace and Generated Schema Bindings

**Files:**
- Create: `web/package.json`
- Create: `web/package-lock.json`
- Create: `web/tsconfig.json`
- Create: `web/next.config.ts`
- Create: `web/vitest.config.ts`
- Create: `web/playwright.config.ts`
- Create: `web/src/lib/schemas/forge.ts`
- Create: `web/src/lib/schemas/fixtures.ts`
- Create: `web/src/lib/schemas/forge.test.ts`
- Create: `scripts/export_web_schemas.py`

**Interfaces:**
- Consumes: Phase A JSON Schemas and reference bundle.
- Produces: `DomainEventV1Schema`, `RunBundleV1Schema`, `CueMapV1Schema`, `ReplayStateV1Schema`, inferred TypeScript types, and `npm run schemas:check`.

- [ ] **Step 1: Write failing schema-contract tests**

Test a valid Python-produced bundle and reject missing fields, extra authority fields, invalid 64-hex hashes, noninteger sequence, wrong schema version, nonfinite values, and unknown lifecycle states.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- forge.test.ts`
Expected: workspace/modules are absent.

- [ ] **Step 3: Bootstrap the strict web workspace and schema exporter**

Lock the installed dependency tree; the exporter converts Phase A schemas without duplicating domain constants by hand. Add `npm run typecheck`, `test`, `build`, and `test:e2e`.

- [ ] **Step 4: Run GREEN and production build**

Run: `cd web && npm test -- forge.test.ts && npm run typecheck && npm run build`
Expected: schema tests, strict typecheck, and an empty-shell Next production build pass.

- [ ] **Step 5: Commit**

Commit: `build: bootstrap typed forge instrument`

### Task 2: Client Event-Chain Verifier and Verified Run Store

**Files:**
- Create: `web/src/lib/run-store/verify-event.ts`
- Create: `web/src/lib/run-store/reducer.ts`
- Create: `web/src/lib/run-store/selectors.ts`
- Create: `web/src/lib/run-store/provider.tsx`
- Create: `web/src/lib/run-store/reducer.test.ts`
- Create: `web/src/lib/run-store/verify-event.test.ts`

**Interfaces:**
- Consumes: validated `DomainEventV1` and final manifest/bundle result.
- Produces: `VerifiedRunState`, `acceptEvent(state, event)`, `sealRun(state, verification)`, `rejectRun(state, reason)`, and selectors for selected event/shell/creature/claim.

- [ ] **Step 1: Write failing reducer tests**

Assert lifecycle transitions, exact hash-chain acceptance, duplicate idempotence only for byte-identical already accepted events, fork rejection, run-ID rejection, final seal prerequisites, authoritative GOLD only after sealed COMMITTED plus lineage edge, and stable selection across tab changes.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- run-store`
Expected: missing modules.

- [ ] **Step 3: Implement verification and pure reducer**

Use Web Crypto SHA-256 over the Phase A canonical JSON algorithm. Never store lifecycle authority in localStorage; URL state may request a selection but the reducer resolves it against verified records.

- [ ] **Step 4: Run GREEN and mutation tests**

Run: `cd web && npm test -- run-store`
Mutate sequence, previous hash, payload, run ID, cue version, admission state, and final manifest. Expected: each mutation reaches `REJECTED` with the last valid event intact.

- [ ] **Step 5: Commit**

Commit: `feat: verify forge event chains in browser`

### Task 3: Local Python Runner, Run Transport, and Reconnect Protocol

**Files:**
- Create: `web/src/server/run-transport/types.ts`
- Create: `web/src/server/run-transport/local-python.ts`
- Create: `web/src/server/run-transport/filesystem-store.ts`
- Create: `web/src/server/run-transport/limits.ts`
- Create: `web/src/app/api/runs/route.ts`
- Create: `web/src/app/api/runs/[runId]/events/route.ts`
- Create: `web/src/app/api/runs/[runId]/bundle/route.ts`
- Create: `web/src/server/run-transport/local-python.test.ts`
- Create: `web/src/app/api/runs/api.test.ts`

**Interfaces:**
- Consumes: `FeedRequestV1` and Phase A instrumented CLI JSON.
- Produces: `RunTransport.start(request)`, `events(runId, cursor)`, `bundle(runId)`, `status(runId)`, `deleteExpired(now)`, and HTTP POST/events/bundle endpoints.

- [ ] **Step 1: Write failing transport tests**

Assert one active run/session, seed/focus validation, empty isolated output directory, 60-second timeout, bounded stdout/stderr, no shell interpolation, exact reconnect cursor replay, wrong-head rejection, completed bundle availability, and cleanup without deleting canonical fixtures.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- run-transport api.test.ts`
Expected: missing transport and routes.

- [ ] **Step 3: Implement local adapter and route handlers**

Spawn `python3 -m ancestral_forge.cli instrumented-run` with an argument array, explicit cwd/env allowlist, and an isolated temporary directory. Route handlers expose structured queue/computation state and never parse human log lines as truth.

- [ ] **Step 4: Run GREEN plus reconnect integration**

Run: `cd web && npm test -- run-transport api.test.ts`
Start seed 33, disconnect after a mid-run event, reconnect with verified sequence/head, and require the remaining identical chain plus a sealed valid bundle.

- [ ] **Step 5: Commit**

Commit: `feat: bridge web instrument to isolated forge runs`

### Task 4: Five-Tab Field Book and Media-Free Shell Renderer

**Files:**
- Create: `web/src/app/layout.tsx`
- Create: `web/src/app/page.tsx`
- Create: `web/src/app/globals.css`
- Create: `web/src/components/navigation/FieldBookTabs.tsx`
- Create: `web/src/components/room/RoomProjection.tsx`
- Create: `web/src/components/trace/TraceProjection.tsx`
- Create: `web/src/components/evidence/EvidenceProjection.tsx`
- Create: `web/src/components/experiments/ExperimentsProjection.tsx`
- Create: `web/src/components/specimen/SpecimenProjection.tsx`
- Create: `web/src/components/shared/ErrorBoundary.tsx`
- Create: `web/src/components/shared/AccessibleEvent.tsx`
- Create: `web/src/components/field-book.test.tsx`

**Interfaces:**
- Consumes: `VerifiedRunStore` selectors.
- Produces: persistent tabs and a seven-shell plain-state room that derives all labels and unlocks from verified events.

- [ ] **Step 1: Write failing projection tests**

Assert asleep invitation copy, all five tabs, seven distinct research verbs, selected-event persistence, exact `WITHHELD`/`PROVISIONAL`/`SEALED`/`REJECTED` rendering, SCAR/GOLD non-color cues, keyboard tab order, and raw-evidence survival when a projection throws.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- field-book.test.tsx`
Expected: components absent.

- [ ] **Step 3: Implement the field-book shell without film or audio**

Use semantic HTML first. Room unlock comes from the verified shell obligation selector, not scroll position, timer, CSS completion, or media state.

- [ ] **Step 4: Run GREEN, typecheck, and browser keyboard smoke**

Run: `cd web && npm test -- field-book.test.tsx && npm run typecheck && npm run test:e2e -- field-book-keyboard`
Expected: the seed-33 reference is fully understandable with video/audio directories absent.

- [ ] **Step 5: Commit**

Commit: `feat: add evidence-first five-tab field book`

### Task 5: Evidence Drawer, Trace Observatory, and Seven Local Benches

**Files:**
- Create: `web/src/components/evidence/EvidenceDrawer.tsx`
- Create: `web/src/components/trace/TraceObservatory.tsx`
- Create: `web/src/components/trace/CausalModes.tsx`
- Create: `web/src/components/benches/BenchRouter.tsx`
- Create: `web/src/components/benches/CommissionBench.tsx`
- Create: `web/src/components/benches/TwinNurseryBench.tsx`
- Create: `web/src/components/benches/PublicCorridorBench.tsx`
- Create: `web/src/components/benches/HiddenGateBench.tsx`
- Create: `web/src/components/benches/RestorationBench.tsx`
- Create: `web/src/components/benches/AdmissionBench.tsx`
- Create: `web/src/components/benches/PortableGiftBench.tsx`
- Create: `web/src/components/benches/benches.test.tsx`

**Interfaces:**
- Consumes: selected event, trace batch, receipts, report, claims, replay state.
- Produces: exact source/evidence traversal, forward/reverse/lateral/recursive trace modes, and shell-local read-only research views.

- [ ] **Step 1: Write failing bench tests**

For each shell, assert the named proof obligation, source span/hash, causal parent, evidence references, supported raw JSON, and one tempting invalid state. Assert hidden expected/actual values are absent before seal and present after disclosure. Assert `Try this counterfactual` returns a new run ID and never appends to the inspected run.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm test -- benches.test.tsx`
Expected: components absent.

- [ ] **Step 3: Implement shared evidence primitives and focused benches**

Keep bench components small; common receipt/source/claim rendering lives in shared primitives, while each bench owns its research question and failure state.

- [ ] **Step 4: Run GREEN and source-to-control traversal E2E**

Run: `cd web && npm test -- benches.test.tsx && npm run test:e2e -- evidence-traversal`
Start from a visible creature event, traverse event → receipt → source → strategy comparison → specimen, then return with the same selection.

- [ ] **Step 5: Commit**

Commit: `feat: expose forge evidence and room benches`

### Task 6: Feed Ritual, Sealed Replay, Meeting Handoff, and Phase Gate

**Files:**
- Create: `web/src/components/feed/FeedRitual.tsx`
- Create: `web/src/components/feed/RunStatus.tsx`
- Create: `web/src/components/replay/ReplayControls.tsx`
- Create: `web/src/components/meeting/ResearchWalkthroughLink.tsx`
- Create: `web/src/lib/meeting/mailto.ts`
- Create: `web/e2e/media-free-flow.spec.ts`
- Create: `web/e2e/reconnect-and-corruption.spec.ts`
- Create: `web/e2e/accessibility.spec.ts`
- Modify: `web/src/app/page.tsx`

**Interfaces:**
- Consumes: run transport and verified store.
- Produces: bounded feed submission, honest live/replay labels, pause/scrub presentation control, download, and post-proof no-storage mail handoff.

- [ ] **Step 1: Write failing E2E tests**

Assert legal/illegal feeds, `LIVE EXECUTION` only during computation, `COMPUTED LIVE · PLAYING VERIFIED TRACE` afterward, honest seed-33 replay fallback, pause/scrub leaving sealed data unchanged, media-free shell completion, corruption rejection, keyboard/screen-reader labels, and mailto visibility/content only after a sealed supported result.

- [ ] **Step 2: Run RED checks**

Run: `cd web && npm run test:e2e -- media-free-flow reconnect-and-corruption accessibility`
Expected: flows absent.

- [ ] **Step 3: Implement the ritual and handoff**

Mailto includes only public run URL, run ID, selected supported claim, and meeting subject. No contact form or analytics payload is introduced.

- [ ] **Step 4: Run the complete Phase B gate**

Run:

```sh
PYTHONPATH=src python3 -m unittest discover -s tests -v
cd web
npm test
npm run typecheck
npm run build
npm run test:e2e -- media-free-flow reconnect-and-corruption accessibility evidence-traversal
```

Execute Playwright with media directories unavailable. Expected: a visitor can feed/replay, traverse all five tabs and seven benches, verify raw evidence, download the bundle, and open the correctly gated mail handoff.

- [ ] **Step 5: Commit**

Commit: `feat: ship media-independent forge instrument`

## Self-Review Record

- Spec coverage: bounded feed, lifecycle labels, reconnect, five tabs, evidence drawer, trace modes, seven benches, sealed replay, meeting handoff, accessibility, and failure containment are assigned.
- Step scan: schema, state, transport, field book, benches, and full flow each end in an independent reviewable deliverable.
- Type consistency: all UI data comes from Phase A Zod bindings; `VerifiedRunStore` is the only state authority consumed by projections.
- Review focus: bad direct links, reconnect forks, component failures, pre-seal hidden access, and premature/private meeting links have owning tests.
- Proportion: component responsibilities and contracts are fixed without prescribing visual implementation code.
