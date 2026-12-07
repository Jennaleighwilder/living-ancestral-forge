# Full Murder Kernel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the seven simultaneously visible proof shells with a real sequential Murder Lock kernel: 33 verified internal tumblers distributed across seven nested Forge rooms, ending in a portable, independently verifiable `.wren-gift` capsule.

**Architecture:** A Rust state machine compiled reproducibly to native and WASM owns deterministic lock mechanics. A Next.js authority service binds those mechanics to durable session state and existing verified Forge events, then signs compare-and-swap transition receipts. The existing Python Forge engine remains the research and gift authority. The UI mounts only the admitted room, while exact music and film assets render signed state through separate render receipts.

**Tech Stack:** Rust, WebAssembly, pinned Docker builds, TypeScript, Next.js 16, React 19, Zod, Vitest, Playwright, Python 3.11+, Ed25519, SHA-256, canonical JSON, durable SQL/KV compare-and-swap storage.

**Spec:** `docs/architecture/full-murder-kernel-v1.md`

## Global Constraints

- Preserve `forge/verified-bundle.zip` byte-for-byte.
- Do not import the unrelated WEST-OS prompt-injection scanner as the frequency kernel.
- Do not expose hidden fixtures, server signing keys, or scramble secrets to the browser.
- Do not let music, film, animation, or client WASM authorize a transition.
- Use the canonical 33 Voices catalog digest `7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2`.
- Run each task test-first; commit only after focused and regression checks pass.
- Production must fail closed without durable storage and signing configuration.

## Review Focus

- Sequential room authority, not visual nesting alone.
- Replay, stale-write, fork, skip, and tamper resistance.
- Native/WASM parity and reproducible build hashes.
- Honest negative artifacts and immutable scars.
- Exact binding between verified events, cues, assets, and render receipts.

---

### Task 1: Pin rules and define contracts

**Files:**

- Create: `kernel/rules/voice-rules-v2.json`
- Create: `kernel/rules/provenance.json`
- Create: `web/src/lib/murder/contracts.ts`
- Create: `web/src/lib/murder/contracts.test.ts`
- Modify: `web/src/lib/schemas/forge.ts` only if generated schema integration requires it

- [x] Write failing tests for exactly 33 unique labels, the 5/5/5/5/5/7/1 room map, canonical receipt fields, state enums, and catalog digest.
- [x] Copy the catalog byte-for-byte and add provenance without inventing an unavailable source commit.
- [x] Implement strict Zod contracts for session, attempt, room receipt, recovery, Conductor, and render receipt.
- [x] Reject unknown fields on signed payloads.
- [x] Run `npx vitest run src/lib/murder/contracts.test.ts` from `web/` and record the passing output: 1 file, 7 tests.
- [x] Run the full web suite: deployment contract, schema check, 28 files, 157 tests; commit.

### Task 2: Build the Rust Murder kernel

**Files:**

- Create: `kernel/Cargo.toml`
- Create: `kernel/src/lib.rs`
- Create: `kernel/src/catalog.rs`
- Create: `kernel/src/transforms.rs`
- Create: `kernel/src/state.rs`
- Create: `kernel/src/conductor.rs`
- Create: `kernel/tests/golden_vectors.rs`
- Create: `kernel/tests/state_machine.rs`

- [x] Write golden-vector failures for all 33 rules, including byte boundaries, repeated words, positional parse, and Levenshtein reversal.
- [x] Write state-machine failures for sequential rooms, SCAR, deterministic scramble inputs, three-strike LOCKJAW, recovery, and immutable history.
- [x] Write Conductor failures for SILENCE, DISCORD, and HARMONY.
- [x] Implement transforms without locale-dependent behavior.
- [x] Implement canonical chain-head hashing and pure transition evaluation.
- [x] Run native tests inside the inspected Rust container: 2 integration files, 8 tests; commit.

### Task 3: Produce one reproducible native/WASM build

**Files:**

- Create: `kernel/Dockerfile`
- Create: `scripts/build_murder_kernel.sh`
- Create: `web/src/lib/murder/wasm-loader.ts`
- Create: `web/src/lib/murder/wasm-parity.test.ts`
- Create: `kernel/build-manifest.schema.json`

- [x] Write a parity test that fails until Node/WASM output matches native golden vectors byte-for-byte.
- [x] Pin the Rust container image by digest and install the hash-pinned Rust WASM standard library.
- [x] Emit `kernel.wasm`, SHA-256, compiler versions, source digest, rule digest, and build command.
- [x] Build twice in clean containers and assert identical WASM hashes: `3d1aa89a83e782a66bd03f838636d952de079386b22de198d270075c0839d36f`.
- [x] Load the same WASM artifact through the shared browser/server TypeScript ABI.
- [x] Run parity and full web tests and commit. Clean-clone verification: TypeScript passed; deployment contract 1/1; Vitest 29 files and 159 tests passed.

### Task 4: Add the authoritative session ledger

**Files:**

- Create: `web/src/server/murder/store.ts`
- Create: `web/src/server/murder/memory-store.ts`
- Create: `web/src/server/murder/durable-store.ts`
- Create: `web/src/server/murder/authority.ts`
- Create: `web/src/server/murder/signing.ts`
- Create: `web/src/server/murder/authority.test.ts`

- [x] Write failures for duplicate attempts, stale chain heads, forks, skipped rooms, replayed nonces, invalid signatures, and missing production configuration.
- [x] Define one storage interface with atomic compare-and-swap.
- [x] Implement the isolated memory adapter for tests only.
- [x] Confirm the current official Vercel-compatible durable store and transaction API before selecting the production dependency: Neon Postgres through Vercel Marketplace.
- [x] Implement production durable compare-and-swap and append-only receipts with a row-locked Postgres function and mutation-rejecting trigger.
- [x] Sign transition receipts with Ed25519 and key IDs; never serialize private keys.
- [x] Run focused and full web tests and commit. Clean-clone gate: TypeScript passed; focused authority 10/10; full Vitest 30 files and 169 tests; production Next build passed.

### Task 5: Bind transitions to the verified Forge run

**Files:**

- Create: `web/src/app/api/murder/sessions/route.ts`
- Create: `web/src/app/api/murder/sessions/[sessionId]/attempts/route.ts`
- Create: `web/src/app/api/murder/sessions/[sessionId]/recover/route.ts`
- Create: `web/src/app/api/murder/sessions/[sessionId]/conduct/route.ts`
- Create: `web/src/server/murder/forge-binding.ts`
- Create: `web/src/app/api/murder/api.test.ts`

- [x] Write API failures for unauthorized access, malformed bodies, cross-run session reuse, hidden-fixture disclosure, skipped events, and stale receipts.
- [x] Resolve only verified events already admitted by the existing run reducer/transport contract.
- [x] Bind every decision to exact event IDs, replay checksum, and prior chain head.
- [x] Apply request-size, attempt, and rate limits.
- [x] Return signed public receipts without server-only decision material. Conductor validity flags are server-owned; production fails closed until the Task 8 portable-evidence verifier is installed.
- [x] Run focused API, deployment-contract, and full web tests and commit. Clean-clone gate: TypeScript passed; focused API/authority/contracts 26/26; full Vitest 31 files and 178 tests; production Next build passed with all four Murder routes.

### Task 6: Replace the shell list with the real nested cabinet

**Files:**

- Create: `web/src/components/murder/MurderCabinet.tsx`
- Create: `web/src/components/murder/MurderRoom.tsx`
- Create: `web/src/components/murder/TumblerRing.tsx`
- Create: `web/src/components/murder/LockjawRecovery.tsx`
- Create: `web/src/components/murder/Conductor.tsx`
- Create: `web/src/components/murder/MurderCabinet.test.tsx`
- Modify: `web/src/components/room/RoomProjection.tsx`
- Modify: `web/src/app/globals.css`

- [x] Write DOM failures proving future rooms are absent, not merely hidden.
- [x] Write interaction failures for one active room, browser-verified Ed25519 unlock, SCAR, signed-commitment scramble, LOCKJAW, C-E-G recovery, and idempotent refresh.
- [x] Render each room as a tactile treehouse/music-box mechanism while keeping evidence inspection separate and explicit.
- [x] Preserve native keyboard controls, explicit screen-reader names and states, the existing mobile collapse, and the global reduced-motion gate.
- [x] Run component, authority, API, full web, and production-build gates. Clean-clone gate: TypeScript passed; focused cabinet/API/verification/field-book 26/26; full Vitest 33 files and 182 tests; production Next build passed with all four Murder routes.

### Task 7: Bind score and film to admitted state

**Files:**

- Create: `web/src/lib/murder/cue-resolver.ts`
- Create: `web/src/lib/murder/render-receipt.ts`
- Create: `web/src/lib/murder/cue-resolver.test.ts`
- Create: `web/src/app/api/murder/sessions/[sessionId]/render/route.ts`
- Create: `web/src/components/murder/MurderSensoryStage.tsx`
- Modify: `web/src/lib/media/cue-registry.ts`
- Modify: `web/src/components/audio/AudioControls.tsx`
- Modify: `web/public/media/runtime-manifest.json`

- [x] Write failures for wrong event ID, wrong stem, wrong film, altered asset hash, and presentation attempting to unlock a room.
- [x] Map SILENCE, DISCORD, HARMONY, SCAR, LOCKJAW, recovery, and room admission to exact hashed assets/stems; Room II binds the selected “Before the Rhythm” master, ranked-event lead stem, accepted Grok film, and poster.
- [x] Emit signed, idempotent audio/video render receipts from the admitted cue plan and persist them in an append-only sensory-receipt table without changing the authority chain.
- [x] Keep missing optional media non-authoritative while visibly reporting the missing render.
- [x] Run media provenance, component, API, full web, and production-build gates. Clean-clone gate: 47/47 media provenance checks; 35 Vitest files and 189 tests; TypeScript and production Next build passed with the sensory render route.

### Task 8: Extend `.wren-gift` with the Murder capsule

**Files:**

- Modify: `src/chimera_foundry/gift_manifest.py`
- Modify: `src/chimera_foundry/mirror_gift.py`
- Create: `src/chimera_foundry/murder_capsule.py`
- Create: `tests/test_murder_capsule.py`
- Create: `web/src/lib/murder/portable-verifier.ts`
- Create: `web/src/lib/murder/portable-verifier.test.ts`

- [x] Write failures proving the original verified bundle hash changes under any mutation.
- [x] Write failures for missing rooms, altered transcript order, invalid Conductor signature, wrong kernel hash, and forged HARMONY.
- [x] Package the capsule inventory from the architecture spec without modifying original bundle bytes.
- [x] Verify positive and sealed-negative gifts offline with the dependency-free `murder/verify.mjs` carried inside each gift.
- [x] Verify descendant evidence appends without history rewrites.
- [x] Run focused Python/TypeScript tests, the portable verifier, and both full suites; commit. Task-focused gate: 31 adjacent Python gift/specimen tests; 36 Vitest files and 193 tests passed once; TypeScript and production Next build passed. A later full-web rerun exposed one unrelated existing rate-limit timing flake (the 31st request crossed the one-second window and returned 201); the final capsule/receipt subset passed 5/5. The 212-test full Python command was also run: its Murder/Mirror failures came from a zero-byte iCloud-dehydrated pinned engine, which was restored byte-for-byte and the 21 affected tests then passed. One unrelated collage endpoint remains dehydrated and keeps that full-tree media test outside the Task 8 green gate.

### Task 9: Verify the complete release path

**Files:**

- Create: `web/e2e/murder-lock.spec.ts`
- Modify: `scripts/deployment_contract.test.mjs`
- Modify: `.env.example` or `web/.env.example`
- Modify: `vercel.json` and `web/next.config.ts` only when verified routing requires it
- Create: `docs/production/full-murder-release-receipt.md`

- [x] Exercise commission through HARMONY in a clean browser and verify every room receipt.
- [x] Exercise SCAR, LOCKJAW, recovery, stale tab, replay, tamper, refresh, reconnect, reduced motion, and negative artifact paths.
- [x] Prove production rejects an absent signing key and non-durable store.
- [x] Run native tests, reproducible WASM build, parity tests, Python suite, web suite, typecheck, build, media checks, and Playwright. The authored previsual packet was recovered byte-for-byte from the earlier Full Murder worktree, its one dataless iCloud frame was materialized rather than recreated, the collage-provenance test passed 7/7, and the full Python tree now passes 221/221.
- [ ] Deploy a preview, verify browser -> authority -> Forge -> artifact end-to-end, and record exact deployment and artifact hashes.
- [ ] Request code review, address findings, rerun the complete release gate, and commit the final receipt.
