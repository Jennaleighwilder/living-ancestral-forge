# Seven-room score production custody

`seven-room-score.json` is the machine-readable contract for **The Room Remembers**. It defines seven independent room movements, their real Forge events and cue allowlists, shared motif meanings, muted fallbacks, required stems, and finale proof layers.

No approved song master or separated production stem is present yet. Every movement is therefore marked `TIMING_ONLY`, every temporary guide must audibly or visually carry `TEMPORARY TIMING GUIDE — NOT A LAUNCH MASTER`, and Task 5's launch validator must reject it. Changing the JSON label does not approve an asset; approval requires the final master/stem files, their hashes, ownership terms, and Jennifer's recorded approval.

## Production rules

- Audio is a disposable presentation renderer. It cannot dispatch an event, unlock a shell, change admission, create lineage, or alter a checksum.
- Every scheduled accent retains its verified `event_id`, evidence reference, movement, motif, treatment, and presentation time.
- Every ordinary event accent resolves through the movement's explicit `accent_routes` entry to one declared stem or one-shot. The browser may play that approved file, but the route cannot infer an asset from array order or dispatch an event.
- Hidden-gate musical controls are limited to the fixture-pack ID, held-out commitment, one-use access count, and aggregate passed count, total, status, and reason. Hidden case inputs, expected/actual values, active fixture data, and salt never enter music state.
- Candidate-specific returning motifs retain both `event_id` and `child_id`. A selected SCAR candidate cannot inherit another child's GOLD cadence.
- The final movement has five separately addressable orchestral layers. A failed proof withholds only its matching layer; the full cadence requires all five.
- Muted audio, autoplay denial, a missing master, or a run change preserves the same world and replay checksum.

Jennifer's composition packet is in `docs/production/seven-room-songbook.md`. Deliver one full master per room, the listed stems and one-shots, an instrumental or wordless fallback where needed, and a timing map keyed to the registered events.

Approved browser-playable files live below `web/public/media/audio/`; contract paths retain that repository-relative prefix and the player strips `web/public` when forming the public URL. No file outside that directory can satisfy the launch gate.
