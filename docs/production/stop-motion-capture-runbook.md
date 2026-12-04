# Living Forge authored-motion capture runbook

Use this sequence for one cue at a time. A cue does not enter `web/public/media` until every step passes. Never batch twelve unverified clips into one review.

## 1. Lock the contract

Choose exactly one entry in `media-production/contracts/initial-cues.json`. Record its cue ID, event type, actor, beginning state, irreversible state, end state, frame count, frame rate, safe cuts, and evidence view. Do not change the contract to fit a bad take; version the contract and explain the migration.

For `flora_portable_gift`, stop here unless `media-production/contracts/artwork-source-manifest.json` exists and validates as `APPROVED`. The manifest must name Jennifer's exact selected files, source SHA-256 values, approver, and approved crop/trace/print/cut transformation. A reference image, generated still, previsual selection, or filename containing “approved” is not this approval record.

## 2. Build the physical source

Accepted launch methods are:

- photographed practical miniature or replacement-puppet stop motion;
- individually authored cut-paper frames declared as such.

Generated motion, image-to-video, text-to-video, automated in-betweening, frame interpolation, stop-motion filters, and generated morphs cannot become launch frames. They may remain under `media/stop-motion/preproduction/` as clearly excluded previs.

Before capture, photograph the puppet/paper kit, registration marks, light positions, camera support, lens, exposure, and white balance. Lock camera, focus, exposure, and lighting. Give each replacement state a countable identity checklist: actor count, eyes, ears, wings, limbs, tail, status mark, prop, and room architecture.

## 3. Write the dope sheet first

The dope sheet must cover every frame number and mark:

- beginning-state hold;
- each intentional replacement or paper change;
- irreversible-state frame;
- registered safe cuts;
- end-state hold;
- event ID and evidence reference represented by the action.

Rollback uses forward-authored restoration frames. It may contain a separately identified short reverse fragment, but it must not claim that evaluation ran backward.

## 4. Capture and hash every source frame

Export one lossless source image per declared frame. Do not rename or reorder frames after hashing. Record relative path and SHA-256 for every frame in the cue receipt. The first source frame must visually and semantically match the beginning state; the final frame must match the end state; the irreversible safe cut must visibly match the contract.

Record camera, manual exposure, lighting, capture method, ownership/license, dope-sheet hash, event IDs, and evidence references in `media-production/receipts/<cue-id>.json` using `asset-receipt.schema.json`.

## 5. Build the runtime atlas

From the repository root:

```sh
node scripts/build_frame_atlases.mjs \
  --receipt media-production/receipts/<cue-id>.json \
  --output web/public/media/<cue-id>
```

The builder verifies every source and dope-sheet hash, rejects forbidden production methods, requires one image per declared frame, produces a WebP atlas, and extracts beginning/irreversible/end stills. It stages the complete result privately and refuses to overwrite an existing accepted directory. It preserves the original source-frame hashes while scaling only runtime copies as needed to keep the atlas at or below 24 million decoded pixels. For flora it also verifies every file hash in the approved artwork manifest. Copy the emitted receipt-ready export objects (kind, path, hash, dimensions, bytes, codec, and honestly represented state), variant geometry, poster, and reduced-still paths into the receipt/runtime manifest; do not hand-type them from memory.

`web/public/media/runtime-manifest.json` uses schema `living_ancestral_forge_runtime_media/v1`. Each of its twelve cue entries must carry the registered `cue_id` and `event_type`, nonempty `accessible_event_text`, `loading: "lazy"`, a `variants` array containing the emitted `webp-atlas` object (`path`, `codec`, `columns`, `rows`, `frame_width`, `frame_height`), one poster path, and at least three reduced-still paths. The finale additionally carries five `proof_layers`, one separately authored image and accessible sentence for each registered proof. Paths are public-relative (`media/...`) and every one must also appear with its honest kind, represented state, and hash in that cue's receipt. The top-level `initial_preloads` array may contain no more than the current and next registered cue. Both compressed transfer and decoded-pixel budgets must pass.

## 6. Review endpoints and identity

Review the atlas at 1×, room scale, and mobile scale. Compare frame 0, the irreversible cut, and the final frame to the contract and to the prior cue's endpoint. Reject eye/ear/wing/limb/tail drift, changed actor count, camera drift, lighting discontinuity, unreadable status marks, endpoint mismatch, liquid morphing, or hidden information leakage.

For candidate-specific motion, verify the same `child_id`, `event_id`, family anatomy token, and status across cue, poster, stills, evidence, and any linked film. SCAR remains permanent. GOLD requires committed admission plus the accepted lineage edge.

## 7. Validate and browser-test the cue

Run:

```sh
cd web
npm run media:verify -- --fixtures
npm run media:budget
npm test -- asset-schema.test.ts playback-machine.test.ts
npm run test:e2e -- media-matrix visual-continuity audio-motion-accessibility shell-unlocks
```

Exercise complete, skip, reduced motion, missing request, missing codec, slow request, mute, and autoplay denial. Every path must land on the same registered research state and retain the causative event in Trace/Evidence. Media completion must never dispatch a Forge event or unlock a shell.

Before audio launch approval, add `master_asset`, `stem_assets`, and `one_shot_assets` to each score movement. Every declared stem, one-shot, and finale orchestral proof-layer ID must have exactly one path under `web/public/media/audio/` plus its SHA-256 value. The score's explicit `accent_routes` bind each sounding event to a named stem or one-shot; runtime selection never guesses by array order. Verified presentation events select the owning movement and latest accent, approved masters/accents play only after the visitor enables audio, and mute/run changes remain presentation-only. The score may switch to `APPROVED_MASTER`/`APPROVED` only after those bytes verify. A status label without browser-playable hashed audio files is rejected.

## 8. Accept exactly one cue

Append one row to `media-acceptance-log.md` with source hashes, receipt path/hash, runtime paths/hashes, endpoint review, identity review, validator output, browser-test receipt, reviewer, and status. Commit that cue and its receipt together. Start the next cue only after the preceding row is `[VERIFIED]`.

The current `media/stop-motion/preproduction/previsual-manifest-v1.json` remains a valuable fabrication and timing reference. Its own `PREVISUAL_ONLY` production boundary and per-shot statuses control: it is not a source-frame receipt and cannot be copied into the runtime directory as launch motion.
