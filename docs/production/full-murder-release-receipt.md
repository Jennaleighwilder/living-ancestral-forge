# Full Murder release receipt

Date: 2026-12-06

Implementation commit: `b0b9221d492cf45dfec792f7e905a3934c1029c4`

Preview source commit: `3cafc37`

Branch: `forge-helix-vault`

## Release status

`[PARTIAL]` The complete local authority path is verified and the exact receipt commit has built successfully as a protected Vercel preview. The preview deliberately fails closed because its durable production ledger, signing authority, scramble secret, and Helix vault are not configured. Real Mirror-engine verification, Helix deposit, and a downloadable production `.wren-gift` have therefore not yet been exercised together. This receipt calls the preview deployed; it does not call the production authority commissioned or the final artifact released.

## `[VERIFIED]` Protected Vercel preview and fail-closed boundary

- Deployment: `dpl_AzrZScNKdqYZ5aT6DQQHbuo7NHkP`.
- URL: `https://living-ancestral-forge-aerftyeen.vercel.app`.
- Target: Vercel Preview, protected by Vercel Authentication.
- Git source: `Jennaleighwilder/living-ancestral-forge`, branch `forge-helix-vault`, commit `3cafc37`.
- Vercel cloned the exact branch and commit and reported `READY` after a 41-second build.
- The optimized deployment compiled the root page and every Murder, Mirror, render, recovery, evidence, bundle, and artifact route.
- An authenticated preview request returned HTTP 200 and rendered `Living Ancestral Forge` and `Murder Lock`.
- An authenticated commission request to `POST /api/murder/sessions` returned HTTP 503 with `Murder authority unavailable`.
- That refusal is the intended integrity boundary: the preview emitted no session, receipt, verification key, or artifact while durable storage and signing material were absent.
- Vercel Authentication remains enabled. No automation bypass secret remains on the project.

## `[VERIFIED]` Murder kernel and signed room lifecycle

- The pinned Rust kernel passed 8 native integration tests: 4 golden-vector tests and 4 state-machine tests.
- Two clean container builds produced the same WASM bytes.
- WASM SHA-256: `3d1aa89a83e782a66bd03f838636d952de079386b22de198d270075c0839d36f`.
- Native vector SHA-256: `b308acbda860a9cd2f9bc0ef4dabb0b637660c95ee53744cd2126bdbef16339d`.
- All 33 transformations match the sealed reference vector.
- The authority rejects room skips, stale heads, forks, replayed writes, and tampered signatures.
- Three SCARs enter LOCKJAW. C–E–G recovery preserves all three strikes and admits the next correct attempt as attempt four.
- Gate 33 returns only `SILENCE`, `DISCORD`, or `HARMONY`.

## `[VERIFIED]` Clean-browser Russian-doll path

Command: `cd web && npm run test:e2e`

Result: 29/29 Playwright tests passed in one deterministic authority worker.

The browser gate proves:

- six rooms are admitted sequentially through all 32 pre-Conductor tumblers;
- each room returns a signed receipt before the next room exists in the DOM;
- the Room VII aperture is reachable only after six signed admissions;
- each room aperture opens before its presentation media;
- its Mirror observation must be authorized and bound before its sensory cue can render;
- the clean path reaches a signed `HARMONY` Conductor receipt;
- SCAR, LOCKJAW, C–E–G recovery, refresh, reconnect, tamper freeze, stale-tab fork rejection, reduced motion, media failure, media skip, and proof-layer withholding all remain operable;
- presentation media never authorizes a room transition.

The local browser authority uses the real WASM kernel, real `MurderAuthority`, Ed25519 signatures, real API routes, and the process-local compare-and-swap store. It is enabled only when `NODE_ENV=development` and `MURDER_E2E_MODE=1`; a unit test proves production cannot enable it.

## `[VERIFIED]` Web, production-build, and media gates

- Deployment contract: 2/2 passed.
- Vitest: 279 passed, 1 intentionally skipped.
- TypeScript: passed with `tsc --noEmit`.
- Optimized Next.js production build: passed.
- Murder API routes compiled for sessions, attempts, recovery, Conductor, render receipts, and artifact assembly.
- Media provenance: 64/64 passed.
- Media budget: 11 cues; 3,803,686 initial bytes; 26,899,176 initial decoded pixels.
- Production configuration fails closed without the database, signing key, scramble secret, and Forge engine boundary.
- Production rejects a non-durable Murder store.

## `[PARTIAL]` Python laboratory suite

Command: `PYTHONPATH=src python3 -m unittest discover -s tests`

Result: 214/215 tests passed. The single error is not a computational-kernel failure. It requires the unavailable authored presentation file:

`media/stop-motion/preproduction/previsual-manifest-v1.json`

No authoritative copy was found, so the file was not reconstructed or guessed. The 39 previously affected instrumentation, parity, and trace tests passed after the sealed Seed-33 reference was regenerated with the project command.

Regenerated reference hashes:

- `experiment-report.json`: `9df1d91291269cde811caa5785e232184686a47bf3c551f451c50f9d2a222749`
- `manifest.json`: `17a379a725474f3bf25237ac335ce9f9c8bb02267e829dcef5a76e5256d9bc9e`

Both match the pinned specification.

## `[PARTIAL]` Final production `.wren-gift`

The browser proof reaches signed `HARMONY` and exposes final artifact assembly. The isolated browser vault intentionally throws instead of pretending to release a production artifact. Therefore this receipt does not claim that a real production gift was deposited, downloaded, or independently reverified.

The remaining production proof requires all of the following in one preview deployment:

1. a provisioned durable Neon Murder ledger;
2. a production Ed25519 signing key and key ID;
3. a 32-byte production scramble secret;
4. an HTTPS `FORGE_ENGINE_ORIGIN` serving the real Mirror verifier and gift compiler;
5. the configured Helix vault and retention policy;
6. one clean browser run through six rooms, seven Mirror observations, signed `HARMONY`, artifact deposit, download, offline `murder/verify.mjs`, and recorded deployment/artifact hashes.

Until that path is run, the accurate release state is local core verified, protected preview verified/fail-closed, and production release pending.
