# Phase A run bundle V1

The extracted run directory is the authoritative artifact. From the Forge checkout, `instrumented-run --output DIR --seed N` executes the controlled experiment with line tracing, compiles its evidence in place, then independently verifies the published files. `verify-bundle --bundle DIR` reads an existing bundle and reconstructs its seal. The [README](../../README.md#run-and-verify-an-observable-experiment) gives the full commands and the seed-33 parity gate.

## Inputs and publication

The seed is an integer from 0 through 4294967295 inclusive. The CLI constructs `FeedRequestV1(seed, "lineage")`. This focus identifies the procession to follow. Every request runs training and all three held-out controls. The run ID is `sha256:` followed by the SHA-256 of the canonical request.

Choose a missing path or an existing empty directory for the output. The experiment stages its files beside the destination and publishes them by rename. An occupied directory, file, or symlink is rejected and preserved. The compiler then adds the source snapshot and derived files to the published directory and writes `run-bundle.json` last. If compilation fails, the experiment inputs can remain available for inspection. A consumer accepts a run only after verification succeeds.

Keep the root pathname stable during compilation and verification. The compiler takes a nonblocking exclusive `flock` on the root directory inode, and the verifier takes a nonblocking shared lock on that inode for its evidence read. Every participating writer must hold the exclusive lock while changing entries or bytes, including writes through aliases or already-open descriptors. The caller must exclude writers that ignore this advisory lock. Contention causes compilation to raise `ValueError` or verification to return an invalid result. Use a caller-controlled parent directory for the complete CLI run.

The two operations acquire their locks separately. The CLI checks the compiled run ID and both raw chain heads against the observed run. It passes the complete compiler manifest to `verify_run_bundle(directory, expected_manifest=manifest)`. The verifier compares its independently reconstructed inventory and seal with that manifest under its shared lock. A different physical bundle substituted after compilation fails this comparison even when its semantic digest and replay checksum match. Standalone `verify-bundle` verifies the extracted bundle currently at the requested path.

## Evidence on disk

| Relative path | Contents |
| --- | --- |
| `run-bundle.json` | Run ID, raw event and trace chain heads, replay checksum, canonical payload digest, and a sorted inventory of every other file with path, SHA-256, byte count, and role. |
| `v1/` | Original experiment report, V1 manifest, trial and admission receipts, and the training, fixed, random, and lineage SQLite libraries. |
| `compat/experiment-report.v1.json` | Byte-for-byte copy of the V1 report for comparison with the reference. |
| `observation/events.jsonl` | Ordered hash-linked domain events with causal, source, and evidence references. |
| `observation/trace.jsonl.gz`, `observation/source-inventory.json` | Compressed Forge line trace and the inventory that binds source file hashes, the recorded exclusion, and the trace anchor. |
| `observation/heldout-commitments.json`, `observation/heldout-disclosure.json` | Per-pack commitments and their post-seal openings with fixtures and salts. Seed 33 uses the registered salt. Other local Phase A runs derive their study salt from the seed. |
| `source/`, `schemas/`, `research/launch-study-v1.json` | Inventoried Python source at its relative paths, raw-event/semantic-seal/bundle/cue schemas, and experiment registration. |
| `replay-state.json` | State reconstructed from the domain event chain, including rankings, trials, receipt head, and checksum. |
| `cue-map.json` | Presentation mappings keyed by event type. Media and playback have no role in admission, state reconstruction, or verification. |
| `claims.json` | Run-scoped claims with limitations, supporting or contradicting receipts, event IDs, analysis source, and reproduction command. |
| `canonical-payload.json` | Normalized domain evidence and its SHA-256, including a valid raw-event prefix, a separately typed semantic manifest seal, semantic SQLite rows, replay state, and the projected trace anchor. |

Verification checks exact layout and file bytes, opens held-out commitments, replays the events, and checks the report, receipts, stored outcomes, claims, cue map, source references, and trace against their evidence. The raw `ancestral_program_forge_event/v1` chain remains complete and its final `manifest.sealed` event binds `v1/manifest.json`; that V1 inventory binds the report, receipts, and physical SQLite files. The outer `run-bundle.json` inventory and source-inventory trace anchor bind the compressed trace bytes. The canonical payload retains the valid raw prefix before the physical seal, then carries a separate `ancestral_program_forge_semantic_seal/v1` record whose payload binds only the receipt-chain head. That explicit contract, domain-key-ordered SQLite rows, and the projected trace identity remove storage-layout differences without mislabeling the projection as a raw V1 event. JSON digests use UTF-8, sorted keys, compact separators, and finite numbers. File inventories use relative POSIX paths. The outer archive is a transport choice. Verification establishes internal consistency and integrity. Origin authentication requires an external trust root.

The chronological chain uses `prev_hash`. The `caused_by` field identifies the domain input or completed transition that authorized the event. Both tasks descend from the run opening. Sibling children descend from their own parent-loading event, and public cases in one trial descend from its captured workspace. Fixed and random rankings descend from completion of their task's candidate batch. Lineage ranking descends from the verified training-prior update. Replay checks these links, the ranked candidate IDs and prior values, and one restored starting-workspace hash per task across its trials and arms. The private fixture uses directory mode 0755 and file mode 0644 inside the engine's private temporary directory.

Live trace snapshots conceal fixture-construction coordinates from initialization onward and conceal coordinates during a consumed hidden-gate interval. The sealed trace includes the exact locations. Verification compares the ordered source path, file digest, line and event ordinal of every pulse with a fresh execution of the trusted installed engine. An isolated process runs a private copy of the installed Python package with the checked registration from the bundle. It uses its own temporary workspace and executes only installed engine code. The verifier can reuse the independently computed digest for the same request, registration and installed source revision. Exact trace comparison requires a compatible CPython interpreter and engine revision. The semantic seal projection accommodates differences in physical SQLite layout.

## CLI result

Both bundle commands write one UTF-8 JSON object with sorted keys, compact separators, and a final LF to stdout, including when their arguments are malformed. An explicit help request displays argparse's usage and options. On success the JSON contains the independent verifier's run ID, canonical payload SHA-256, and replay checksum. Exit status is 0, `valid` is `true`, and `errors` is empty.

On failure, `valid` is `false` and the three identity fields are `null`. A command syntax error, such as a missing required option or an unexpected flag, exits 2 with `["invalid_arguments"]` in `errors`. Seed validation, execution, compilation, and verification failures exit 1 with the corresponding code in `errors` — `invalid_seed`, `experiment_failed`, `compilation_failed`, or `verification_failed`. Local diagnostics go to stderr. For example, a missing or corrupt bundle produces the following stdout.

```json
{"canonical_payload_sha256":null,"errors":["verification_failed"],"replay_checksum":null,"run_id":null,"valid":false}
```

## Phase A gate

Run the full regression suite and the README's fresh-directory seed-33 commands. The instrumented and plain V1 runs must agree on the report, receipts, and SQLite outcome and lineage rows. The complete compatibility report must match the materialized reference, including its exact file SHA-256. The run verifier uses the installed Forge code or the checkout on `PYTHONPATH`. The later launch specimen adds a standalone verifier and clean-room evaluation. Exact CPython 3.12 and native Linux execution each require a release-gate receipt.
