# Ancestral Program Forge V1 — Integrity Invariants

This design treats a repair as an invariant restoration. Each mechanism below was selected by comparing the Forge's failure to a mature system with the same core operating problem, then translating only the useful principle into the bounded V1 experiment.

| Forge invariant | Failure removed | Proven operating idea | V1 implementation | Regression proof |
|---|---|---|---|---|
| Candidate identity is derived, never asserted | A caller could alter a family or source while retaining ancestry fields | Git's content-addressable object model derives identity from content | `CandidateChild.identity_valid()` recomputes source hash, blessing, lineage, and child ID; evaluation dispatches only an exact approved family/template pair | `test_recorded_source_hash_must_match_approved_template`; `test_tampered_child_identity_cannot_create_wrong_family_prior` |
| Admission has an explicit lifecycle | A terminal receipt could exist even when database admission failed | Transaction journals distinguish intent from commit; SQLite commits all database writes in a transaction or rolls them back | Every attempt writes PREPARED, then records outcome and edge in one SQLite transaction, then writes COMMITTED; exceptions write ABORTED | `test_failed_admission_is_marked_aborted_and_retry_can_continue`; `test_orphan_prepared_admission_fails_semantic_verification` |
| Ancestry truth is enforced at the storage boundary | Direct SQL could create a counted edge for a SCAR | Database constraints and triggers keep invariants valid regardless of application call path | A SQLite trigger accepts an edge only when the matching immutable outcome is GOLD with public pass, zero hidden selection access, one hidden access, and hidden pass | `test_database_rejects_direct_lineage_edge_for_scar` |
| Rollback identity includes structure and executable meaning | Byte-only snapshots lost empty directories and executable modes while claiming restoration | Filesystem snapshots identify objects by type, path, metadata, and content—not bytes alone | Snapshot/hash records root, directories, files, permission modes, and file bytes; restoration rebuilds topology before reapplying modes | `test_exception_restores_modified_deleted_and_created_files`; `test_successful_trial_also_restores_declared_tree_exactly` |
| The verifier owns the checklist | An empty or unknown manifest could define its own passing standard; a valid hash-chain prefix could hide truncation | Trusted metadata systems verify against a fixed role/schema and expected target inventory | Verifier requires the exact V1 schema and six artifact names, binds every hash, checks report head/count, and validates every admission state transition | `test_manifest_must_have_v1_schema_and_complete_inventory`; `test_missing_or_truncated_receipts_make_cli_verification_fail`; `test_orphan_prepared_admission_fails_semantic_verification` |

Primary design references:

- [Git Internals — Git Objects](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects.html)
- [SQLite Transactions](https://www.sqlite.org/lang_transaction.html)
- [SQLite CREATE TRIGGER and RAISE](https://www.sqlite.org/lang_createtrigger.html)
- [SQLite Atomic Commit](https://www.sqlite.org/atomiccommit.html)
- [The Update Framework specification](https://theupdateframework.github.io/specification/latest/)

## Declared V1 envelope

V1 is a single-process, five-candidate experiment. The rollback identity covers path topology, file bytes, and Unix permission modes; it does not claim preservation of ownership, timestamps, extended attributes, or special files. The receipt chain is self-contained tamper evidence and has no external signing root. The PREPARED/COMMITTED/ABORTED protocol detects incomplete completed-run custody; V1 does not claim cross-resource atomic recovery after machine power loss.
