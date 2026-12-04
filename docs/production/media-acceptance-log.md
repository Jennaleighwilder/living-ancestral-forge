# Living Forge media acceptance log

Updated: 2026-12-04

## Contract and pipeline gate

- `[VERIFIED]` Twelve versioned motion contracts exist and the contract validator rejects missing or incomplete source hashes, files over 8 MB, exports over 24 million decoded pixels, forbidden automated methods, unregistered cues, state-coverage mismatch, and pending artwork approval. A still represents only its actual safe-cut state instead of falsely claiming a full transition. Evidence: `npm test -- asset-schema.test.ts` and `npm run media:verify -- --fixtures` (seven invalid receipt fixtures and one pending artwork fixture rejected).
- `[VERIFIED]` Seven code-bound score contracts and seven evidence-bounded songwriting briefs exist. Evidence: `AudioControls.test.tsx` plus `media-bus.test.ts` 12/12.
- `[VERIFIED]` Complete, skip, reduced, failure, stale callback, and individually withheld finale layers are deterministic in the playback machine; Commission resolves to its registered `run.opened` cue instead of the later uncued declaration. Evidence: `npm test -- playback-machine.test.ts` 9/9.
- `[VERIFIED]` The atlas builder and budget checker have non-mutating readiness modes. They do not treat previsual files as launch assets.
- `[VERIFIED]` The room player loads only a registered `webp-atlas` entry for the cue's exact event type, plays it to the contracted endpoint, uses three separately authored reduced-motion stills, and lands through the disposable-media failure path when an accepted manifest names an unavailable atlas. Evidence: `npm test -- runtime-manifest.test.ts` 2/2 and the success/reduced/failure cases in `media-matrix.spec.ts`.
- `[VERIFIED]` Withholding any one final proof keeps the other four separately authored flora layers visible, prevents the completed-gift atlas, and removes the completed authored-stills option while leaving the room and raw evidence available at `MANIFEST_SEALED`. Evidence: `npm test -- UnlockTransition.test.tsx` across all five proof selectors.
- `[VERIFIED]` The user-visible Room mounts the deterministic living-world projection: stable creatures, permanent SCAR marks, lineage-earned GOLD, custodian beetles, scribe moth, one-use-key warden, and threadkeeper. Evidence: desktop/mobile `visual-continuity.spec.ts`.
- `[VERIFIED]` Verified presentation events schedule their owning score movement and explicit named accent route; approved masters, ordinary event stems/one-shots, and finale proof stems have browser playback paths. The control truthfully reports when no approved master is installed. Evidence: `AudioControls.test.tsx`, `media-bus.test.ts`, and `audio-motion-accessibility.spec.ts`.
- `[VERIFIED]` Choosing a verified event enters explicit inspection mode and pauses presentation-only replay, so receipt/source/experiment/specimen traversal cannot silently replace the selected event. Evidence: reducer selection test and `evidence-traversal.spec.ts`.
- `[VERIFIED]` Room I has a machine-validated, frame-complete authored cut-paper packet: 48 explicit replacement-pose frames at 12 fps, exact safe cuts at frames 0/23/47, countable anatomy locks, fixed evidence mapping, and three SHA-256-bound references restricted to `PREVISUAL_ONLY`. The production frames contain original local SVG paper layers with no external pixel sources and no interpolation. The receipt/atlas pipeline requires non-symlinked frame files strictly beneath the packet's production directory and binds acceptance to the exact packet bytes hashed by the receipt. Evidence: `media-production/dope-sheets/cabinet-wakes.json`, SHA-256 `5f097831010e961fb21824197d33c134f172d1dab12174306c5a38525a968fc2`; source manifest SHA-256 `420ba0df3047e36bb71178aa70a29828877d546bc62bde2c2471697468373113`; `build_cabinet_cut_paper_frames.test.mjs`; `media_provenance.test.mjs`; and the accepted visual endpoint review of frames 0, 23, and 47.
- `[VERIFIED]` Room I now has a separate AI-assisted hero-film presentation layer produced from one Midjourney plate and one Grok continuity-repair conversation. The first six-second render is retained and rejected for five-eye drift. The accepted render preserves exactly three eyes, two ears, four wings, one pearl-tail, the locked cabinet, and readable `33`; its web export is silent H.264, 1168×784, 6.041667 seconds, 2,244,816 bytes, SHA-256 `267b0df9…`. The presentation receipt sets `presentation_only: true` and `evidence_authority: false`; video failure and reduced motion return to the independently receipted cut-paper atlas. Evidence: `media-production/presentation-receipts/cabinet-wakes-hero-film-v1.json`, `runtime_media.test.mjs`, `media_provenance.test.mjs`, and the two Room I hero/fallback cases in `media-matrix.spec.ts`.

## Inspected previsual inventory

`media/stop-motion/preproduction/previsual-manifest-v1.json` records a cabinet north star, a generated candidate identity reference, Midjourney room stills, Grok motion tests, reviewed contact sheets, and a 30-frame authored collage bridge. Its controlling status is `PREVISUAL_ONLY`; individual retained pieces are `PREVISUAL_ACCEPTED`, rejected, failed, abandoned, or superseded at the scopes recorded in that manifest.

The original generated stills, motion tests, and collage assembly remain previsual-only at their recorded scopes. A new, separately receipted exception exists only for `cabinet-wakes`: `hero-awakening-three-eye-v1.mp4` is permitted as presentation-only runtime media and is structurally barred from evidence authority. It does not enter the authored source-frame directory or replace the cut-paper receipt. The earlier 19.041667-second collage remains `PREVISUAL_ACCEPTED`, not launch-approved.

The file named `approved-creature-puppet-kit-v1.png` is not a launch approval receipt. The same previsual manifest records it under `prototype_excluded_from_identity_lock` as exploratory and superseded.

## Launch ingest

| Cue / score | Source-frame receipt | Runtime atlas/poster/stills | Browser matrix | Launch status |
|---|---|---|---|---|
| `cabinet-wakes` | `[VERIFIED]` 48 original authored frames; accepted packet and receipt `390e938c…` | `[VERIFIED]` silent 6.04-second hero film `267b0df9…`; 1,284,268-byte authored fallback atlas `05664714…`; distinct poster and three safe-cut still paths | `[VERIFIED]` real MP4 reaches `CABINET_AWAKE`; aborted MP4 loads atlas through frame 47 | `[VERIFIED]` Room I production cue complete |
| `twin-inspection` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `public-approach` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `public-case-pass` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `scar-applied` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `key-burns` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `chamber-restored` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `scribe-arrives` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `admission-aborted-page` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `root-joins` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| `portable-gift-assembly` | absent | absent | skip, reduced-still, failed-atlas, and five-proof withholding paths covered | `[BLOCKED]` Jennifer-approved artwork source manifest, 96 production frames, and receipt required |
| `inherited-memory` | absent | absent | contract/fallback path covered | `[BLOCKED]` production frames and receipt required |
| Seven room songs | no approved masters/stems | no launch audio | mute/autoplay state path covered | `[BLOCKED]` seven Jennifer-written or approved masters plus registered stems/one-shots and hashes required |

## Exact launch-gate result

`npm run media:verify -- --launch` correctly fails. The missing dependencies are:

1. `media-production/contracts/artwork-source-manifest.json` approved by Jennifer with exact source paths, SHA-256 values, and transformation notes.
2. Eleven additional frame-complete dope sheets and eleven valid asset receipts with one hash per production source frame. Room I is accepted and receipt-bound.
3. Runtime manifest entries for the remaining eleven cues, each with an event-matched atlas variant, accessible event text, poster, and at least three reduced-motion stills, plus five separately authored finale flora proof layers; every path must be receipt-bound, lazy-loaded, under decoded/transfer budgets, and only current and next may preload. Room I's runtime entry passes the current 1-cue budget and browser path.
4. Seven approved song masters and every contracted stem/one-shot/finale proof-layer stem as browser-playable `web/public/media/audio/` SHA-256-bound assets; all current score entries are truthfully marked temporary/awaiting approval.
5. The resulting `web/public/media` launch assets and hashes.

Room I is accepted as the first production cue; the complete twelve-cue launch remains blocked by the exact remaining dependencies above. The complete media-free research instrument remains the required fallback throughout production.
