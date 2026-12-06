# Full Murder Kernel v1

Status: approved architecture; implementation in progress.

Companion specification: [`wren-gift-mirror-handoff-v1.md`](wren-gift-mirror-handoff-v1.md) defines the final two-generation `.wren-gift`, Mirror dossier, receiving-AI protocol, and descendant continuation contract.

## Purpose

The Living Ancestral Forge is a seven-room Russian-doll research instrument. The full Murder Lock mechanism is the transition kernel under those rooms. It is not a theme, a quiz, a soundtrack, or a second experiment running beside the Forge.

The kernel has 33 deterministic internal tumblers. They are derived from the canonical `voices-lab.rules.v2` catalog whose source SHA-256 is `7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2`. The source repository did not expose a resolvable Git `HEAD` during inspection, so commit provenance is unknown and must not be invented. A byte-for-byte source copy and provenance manifest are vendored into this repository.

The user operates seven tactile rooms. The mechanism evaluates all 33 tumblers internally. No user is required to type 33 classroom answers.

## Non-negotiable boundaries

1. The verified Forge event chain remains the authority for research claims.
2. The Murder kernel may admit, withhold, scramble, scar, recover, and conduct a transition. It may not rewrite an earlier event or receipt.
3. Film, creatures, music, lighting, and motion render admitted state. They never create or prove it.
4. Only one room is active. Room `N+1` is not mounted or addressable until a signed transition receipt for room `N` verifies.
5. The original `forge/verified-bundle.zip` remains byte-for-byte unchanged inside every `.wren-gift`.
6. Hidden fixtures and withheld answers never cross the server trust boundary.
7. Browser calculations are advisory. A server-signed transition receipt is required to unlock the next room.
8. Recovery never erases strikes, scars, rejected attempts, or lineage.

## The nested lock

| Room | Existing Forge obligation | Murder tumblers | Room transition |
| --- | --- | --- | --- |
| I — Commission | Freeze and name the request | 01–05 | Seed sentence and run contract become immutable |
| II — Twin Nursery | Prove equal starting material | 06–10 | Five candidates receive a shared, verified origin |
| III — Public Corridor | Evaluate visible thresholds | 11–15 | Expected and actual public events are bound |
| IV — One-use Hidden Gate | Consume the held-out key once | 16–20 | Hidden evaluation admits exactly one crossing |
| V — Restoration Chamber | Restore captured state | 21–25 | Before-tree and after-tree hashes must agree |
| VI — Admission Archive | Commit the actual outcome | 26–32 | GOLD, SCAR, or ABORTED is pressed into lineage |
| VII — Portable Gift Forge | Verify portable handoff | 33 | The Conductor resolves SILENCE, DISCORD, or HARMONY |

The 33 catalog rules are deterministic transforms, but a room transition also requires its existing Forge obligation. Passing the voice transforms alone never opens a room.

## State machine

Each session has one append-only state:

```text
COMMISSIONED -> ROOM_ACTIVE -> ROOM_ADMITTED -> ... -> CONDUCTING -> SEALED
                                 |                    |
                                 +-> LOCKJAW --------+
                                 +-> ABORTED
```

Each attempt records:

- session ID, run ID, room, tumbler range, and attempt number;
- input digest and canonical output digests;
- prior chain head and resulting chain head;
- verified Forge event IDs consumed by the decision;
- strike or recovery decision;
- cue and media authorization IDs;
- kernel build digest and rules-catalog digest;
- server signature and signing-key ID.

The transition endpoint uses compare-and-swap on the prior chain head. Replays, forks, stale clients, skipped rooms, and modified receipts fail closed.

## Strikes, scramble, and LOCKJAW

- A rejected attempt appends a `SCAR` and increments the room strike count.
- Rejection produces a deterministic scramble derived from the session ID, room, attempt, prior chain head, and server secret. It is reproducible for audit without being client-selectable.
- Three room strikes enter `LOCKJAW`.
- Recovery uses the declared C–E–G pattern and an explicit recovery receipt. Recovery returns the same room to active state; it does not open the next room or erase history.
- Rate limits and replay checks are enforced by the authority service, not by animation timing.

## Gate 33 Conductor

The Conductor is not a success screen. It verifies the complete chain.

- `SILENCE`: gate 33 is malformed, its own transform fails, or the request is unauthorized.
- `DISCORD`: gate 33 is valid but any prior tumbler, room receipt, final proof layer, mirror dossier, or gift-manifest obligation is absent or invalid.
- `HARMONY`: all 33 tumblers, all seven room receipts, the verified Forge chain, five final proof layers, Mirror dossier, and `.wren-gift` manifest verify.

Only `HARMONY` can seal a positive portable artifact. A negative or incomplete run may still produce an explicitly negative evidence artifact, but it cannot impersonate a successful gift.

## Runtime split

### Native/WASM kernel

A Rust crate owns catalog parsing, deterministic transformations, room mapping, state transitions, chain hashing, strike accounting, scramble derivation inputs, LOCKJAW semantics, and Conductor evaluation. A pinned Docker toolchain compiles one version to native tests and `wasm32-unknown-unknown`.

The exact same WASM build is used by:

- the browser for tactile prediction and immediate rendering; and
- the Node authority for authoritative evaluation before signing.

Native/WASM parity vectors are release gates. The browser never holds the signing key or server scramble secret.

### Authority service

The Next.js authority service owns authentication, durable session state, compare-and-swap, verified Forge event lookup, rate limits, secret material, and Ed25519 signatures. Production must fail closed when durable storage or signing configuration is absent. Local tests use an isolated adapter with the same contract.

#### Durable authority selection (confirmed 2026-12-05)

Production state uses Neon Postgres provisioned through the Vercel Marketplace. Vercel's current storage guidance identifies Marketplace Postgres for structured state requiring ACID transactions, and the current Neon serverless driver supports Vercel Functions and standard Postgres transactions. The authority deliberately does not use Blob, Global Config, or Redis as its system of record.

The `murder_v1_compare_and_append` Postgres function locks one session row with `FOR UPDATE`, rechecks the expected chain head, rejects a consumed nonce, reserves a fresh nonce, updates the session, and appends one immutable receipt in the same transaction. The receipt table has a database trigger that rejects updates and deletes. A losing fork therefore cannot update the chain, append a receipt, or consume its nonce.

Primary references:

- <https://vercel.com/docs/marketplace-storage>
- <https://vercel.com/docs/postgres>
- <https://github.com/neondatabase/serverless/blob/main/README.md>

### Python Forge engine

The existing Python engine remains the research execution and artifact-building authority. Signed Murder receipts are supplied as additional verified evidence; they do not replace the run bundle, evidence chain, replay checksum, Mirror dossier, or original gift payload.

## Sensory receipt boundary

The rendering pipeline is:

```text
verified receipt -> admitted event -> cue resolver -> musical/film state -> render receipt
```

The cue resolver maps admitted event IDs to exact asset and stem hashes. A render receipt records what was played and shown. If a cue or asset digest does not match, the sensory layer is defective, but the underlying laboratory receipt remains intact.

## Portable `.wren-gift` extension

The gift adds an append-only Murder capsule:

```text
murder/kernel.wasm
murder/kernel-manifest.json
murder/voice-rules-v2.json
murder/rules-provenance.json
murder/transcript.jsonl
murder/room-receipts/room-01.json ... room-06.json
murder/conductor-receipt.json
murder/render-receipts.jsonl
murder/verification-key.json
murder/capsule-manifest.json
murder/verify.mjs
```

The six room receipts represent Rooms I–VI. The signed Conductor receipt is the Room VII authority and binds gate 33, the ordered transcript, the exact Forge bundle, the five proof layers, Mirror dossier, and gift manifest. Audio and film share one append-only sensory-receipt ledger because both are presentation-only projections of the same admitted authority receipt; neither receives a second, duplicate evidence identity.

The gift verifier checks the preserved original bundle first, then the Murder capsule, then their signed binding. Future evidence is appended under `murder/descendants/` as a descendant branch. Existing bytes and the historical root are never rewritten.

## Acceptance criteria

1. A client cannot mount, address, or unlock room `N+1` without a valid signed receipt for room `N`.
2. All 33 transforms match pinned golden vectors in native and WASM builds.
3. Replayed, reordered, skipped, stale, forked, or tampered transitions fail closed.
4. Three rejected attempts cause LOCKJAW; recovery is recorded and cannot erase strikes.
5. Gate 33 deterministically emits SILENCE, DISCORD, or HARMONY from verified inputs.
6. Music and film never affect admission, but every rendered cue is receipt-bound to admitted state and asset hashes.
7. A sealed gift verifies offline on a clean machine and preserves the original verified bundle byte-for-byte.
8. A negative result remains portable and honest without being labeled HARMONY.
9. Production refuses in-memory authority state and refuses an absent signing key.
10. Unit, parity, tamper, replay, E2E, build, typecheck, and deployment-contract checks pass before release.
