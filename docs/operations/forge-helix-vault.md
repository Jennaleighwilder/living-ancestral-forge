# Forge Helix Vault Operations

## Release invariant

A `.wren-gift` is downloadable only after the verified archive bytes have one immutable SHA-256 identity, a private Vercel Blob hot copy, an independently credentialed S3-compatible cold copy, and a committed Neon `MATERIALIZED_VERIFIED` transition. A provider response, path, ETag, database row, or local file is never sufficient by itself.

The artifact route preserves the original compiled bytes. It does not rebuild, re-zip, or mutate the gift after custody. The public response contains only the object digest, transition receipt ID, and `x-helix-custody: dual`; storage URLs, bucket names, store IDs, credentials, and human evidence are excluded.

## Environment contract

Required at runtime:

- `HELIX_CUSTODY_REQUIRED=1`
- `HELIX_MAX_OBJECT_BYTES`: positive integer, at most 1 GiB; deployment target is 256 MiB until a measured gift requires more
- `DATABASE_URL`: dedicated Neon role with access only to the `helix_v1_*` tables and functions
- `BLOB_STORE_ID`: private Vercel Blob store ID
- `VERCEL_OIDC_TOKEN`: injected by Vercel; local fallback may use an uncommitted `BLOB_READ_WRITE_TOKEN`
- `HELIX_COLD_S3_BUCKET`, `HELIX_COLD_S3_REGION`
- `HELIX_COLD_S3_ACCESS_KEY_ID`, `HELIX_COLD_S3_SECRET_ACCESS_KEY`; optional short-lived `HELIX_COLD_S3_SESSION_TOKEN`
- `HELIX_COLD_S3_SSE=AES256` or `aws:kms`; `HELIX_COLD_S3_KMS_KEY_ID` is mandatory for KMS
- optional `HELIX_COLD_S3_ENDPOINT`, which must be HTTPS

Missing or malformed configuration fails closed when custody is first requested. It does not make `next build` depend on live storage.

Never commit, print, place in a portable gift, or include in an operator receipt: database URLs, OIDC tokens, Blob tokens, S3 credentials, signed URLs, provider response bodies, or human-subject content.

## Least privilege and retention

- Neon runtime role: execute the Helix functions and select/insert/update only the mutable authority row required by those functions; no schema ownership and no destructive table privileges. Evidence, receipt, binding, location, and recovery tables reject update/delete.
- Blob: private store only. Writes are create-once, exact digest pathname, no random suffix, no overwrite. Use OIDC in Vercel instead of a stored long-lived token.
- Cold S3-compatible role: `PutObject`, `GetObject`, `HeadObject`, and `ListBucket` limited to `helix/v1/sha256/`; no delete permission for the runtime or routine operator.
- Cold bucket: public access disabled, versioning enabled, encryption enabled, and object-lock/retention enabled when the selected provider exposes it. Lifecycle rules must not expire any version earlier than the documented evidence-retention term.

Provider selection, exact price, minimum retention, object-lock mode, and lifecycle dates are intentionally deferred until they are shown and approved before paid provisioning.

## Bounded reconciliation

From `web/`:

```sh
npm run helix:reconcile
npm run helix:reconcile -- --page-size 25 --max-objects 100
```

This is dry-run by default. The default scan is at most 100 identities, with pages of 25; hard limits are 1,000 identities and 100 per page. Each identity can cause at most one verified read from each custodian during inspection. A truncated scan suppresses orphan conclusions rather than mislabelling unseen authority rows.

Targeted repair requires the exact digest and current authority head:

```sh
npm run helix:reconcile -- \
  --repair \
  --object sha256:<64-lowercase-hex> \
  --chain-head sha256:<64-lowercase-hex>
```

There is no prefix repair and no delete mode. `DEGRADED`, `REMOTE_ONLY`, or `REGISTERED` objects repair only from a byte-verified surviving copy. Corruption is reported as `QUARANTINE_REQUIRED`; the operator does not overwrite the immutable digest key.

The report contains only canonical digests, canonical object keys, custody observations, authority states, and actions. Orphan reporting occurs only after all three bounded catalogs complete.

## Exact cold recovery

Preview:

```sh
npm run helix:cold-recovery -- \
  --object sha256:<64-lowercase-hex> \
  --chain-head sha256:<64-lowercase-hex>
```

Execute only after reviewing the preview:

```sh
npm run helix:cold-recovery -- \
  --object sha256:<64-lowercase-hex> \
  --chain-head sha256:<64-lowercase-hex> \
  --execute
```

The operator re-reads and hashes cold bytes, refuses a stale chain head, refuses a corrupt occupied hot key, restores hot immutably, re-reads the restored bytes, then appends a recovery receipt or verified transition. It never accepts a pathname or prefix in place of the digest.

## Alerts and response

Alert on:

- any `QUARANTINED` object;
- any final-gift route returning custody `503`;
- any `DEGRADED` or `REMOTE_ONLY` state older than the retry window;
- repeated provider precondition conflicts;
- authority/store catalog disagreement;
- unexpected request growth against the configured object and scan bounds.

Do not delete “orphans” automatically. Preserve the report, verify the identity and lineage, and decide retention manually.

## Credential rotation

1. Create a new least-privilege credential or OIDC binding.
2. Apply it to preview only and run dry-run reconciliation.
3. Deposit and read one disposable verification object under a new digest.
4. Promote the credential, revoke the former credential, and rerun dry-run reconciliation.
5. Record only rotation time, non-secret credential identifier, deployment ID, command result, and receipt IDs.

Never simulate hot-loss recovery by deleting a real user artifact. The production proof must use a dedicated disposable verification object and its exact receipt chain.
