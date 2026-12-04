# Authored media production custody

This directory defines the evidence contract for the Living Ancestral Forge's practical stop-motion, artwork-derived flora, and proof-gated finale. It does not claim that launch media has been captured or approved.

## Capture rule

Runtime motion may use photographed practical miniatures or authored cut-paper frames. Generated motion, automated interpolation, stop-motion filters, and generated morphs are outside the launch contract. Every accepted export must retain individual source-frame hashes, its dope-sheet hash, capture settings, license or ownership terms, event evidence links, and beginning/irreversible/end world states.

Flora capture cannot begin until a real `APPROVED` artwork source manifest identifies each user-selected source, its SHA-256 hash, and the approved transformation. Placeholder approval is invalid.

## Receipt sequence

1. Select a contract from `contracts/initial-cues.json`.
2. Lock a frame-complete packet in `dope-sheets/` against `contracts/dope-sheet.schema.json`; every generated reference must remain `PREVISUAL_ONLY`.
3. Capture the named beginning, irreversible, and end states at the contract's frame rate.
4. Hash every source frame and the dope sheet.
5. Export each runtime variant below the eight-megabyte per-file limit without interpolation.
6. Record the export hash, endpoint states, license, and event/evidence references in an asset receipt.
7. Run `cd web && npm run media:verify -- --fixtures` before an asset can enter a bundle.

The validator rejects missing hashes, oversized variants, forbidden capture methods, cues outside the Phase C registry, and exports whose first or last state does not match their contract. The five finale layers remain withheld until their corresponding manifest, receipt/event-chain, source-closure, cue-closure, and replay proof exists.
