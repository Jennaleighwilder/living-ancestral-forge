import { neon } from "@neondatabase/serverless";

import {
  HelixDigestSchema,
  HelixLocationReceiptSchema,
  HelixObjectIdentitySchema,
  HelixRecoveryReceiptSchema,
  HelixTransitionReceiptSchema,
  type HelixRecoveryReceipt,
  type HelixTransitionReceipt,
} from "./contracts";
import {
  createRegisteredObject,
  registrationMatches,
  validateRecoveryCommand,
  validateTransitionCommand,
  type HelixIdentityStore,
  type HelixRecoveryCommand,
  type HelixRecoveryResult,
  type HelixRegisterCommand,
  type HelixRegisterResult,
  type HelixSqlQuery,
  type HelixTransitionCommand,
  type HelixTransitionResult,
  type StoredHelixObject,
  type HelixIdentityCatalog,
  type HelixIdentityCatalogPage,
  type HelixIdentityCatalogRequest,
} from "./identity-store";

export const HELIX_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS helix_v1_objects (
    object_sha256 text PRIMARY KEY CHECK (object_sha256 ~ '^sha256:[0-9a-f]{64}$'),
    byte_count bigint NOT NULL CHECK (byte_count >= 0),
    media_type text NOT NULL,
    semantic_role text NOT NULL,
    run_id text NOT NULL CHECK (run_id ~ '^sha256:[0-9a-f]{64}$'),
    generation integer NOT NULL CHECK (generation >= 0),
    parent_object_sha256 text NULL CHECK (parent_object_sha256 IS NULL OR parent_object_sha256 ~ '^sha256:[0-9a-f]{64}$'),
    state text NOT NULL CHECK (state IN (
      'REGISTERED', 'REMOTE_ONLY', 'MATERIALIZING', 'MATERIALIZED_VERIFIED',
      'DEGRADED', 'QUARANTINED', 'RETIRED'
    )),
    chain_head text NOT NULL CHECK (chain_head ~ '^sha256:[0-9a-f]{64}$'),
    identity_json jsonb NOT NULL,
    hot_json jsonb NULL,
    cold_json jsonb NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS helix_v1_receipt_registry (
    receipt_id text PRIMARY KEY CHECK (receipt_id ~ '^sha256:[0-9a-f]{64}$'),
    object_sha256 text NOT NULL REFERENCES helix_v1_objects(object_sha256),
    receipt_kind text NOT NULL CHECK (receipt_kind IN ('transition', 'recovery')),
    recorded_at timestamptz NOT NULL,
    UNIQUE (receipt_id, receipt_kind)
  )`,
  `CREATE TABLE IF NOT EXISTS helix_v1_semantic_bindings (
    object_sha256 text PRIMARY KEY REFERENCES helix_v1_objects(object_sha256),
    semantic_role text NOT NULL,
    run_id text NOT NULL CHECK (run_id ~ '^sha256:[0-9a-f]{64}$'),
    generation integer NOT NULL CHECK (generation >= 0),
    parent_object_sha256 text NULL CHECK (parent_object_sha256 IS NULL OR parent_object_sha256 ~ '^sha256:[0-9a-f]{64}$'),
    binding_json jsonb NOT NULL,
    bound_at timestamptz NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS helix_v1_transitions (
    transition_order bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    receipt_id text NOT NULL UNIQUE,
    receipt_kind text NOT NULL DEFAULT 'transition' CHECK (receipt_kind = 'transition'),
    object_sha256 text NOT NULL REFERENCES helix_v1_objects(object_sha256),
    prior_chain_head text NOT NULL,
    chain_head text NOT NULL,
    from_state text NOT NULL,
    to_state text NOT NULL,
    transition_json jsonb NOT NULL,
    issued_at timestamptz NOT NULL,
    FOREIGN KEY (receipt_id, receipt_kind)
      REFERENCES helix_v1_receipt_registry(receipt_id, receipt_kind),
    UNIQUE (object_sha256, chain_head)
  )`,
  `CREATE TABLE IF NOT EXISTS helix_v1_locations (
    location_order bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    object_sha256 text NOT NULL REFERENCES helix_v1_objects(object_sha256),
    authority_receipt_id text NOT NULL,
    receipt_kind text NOT NULL CHECK (receipt_kind IN ('transition', 'recovery')),
    custodian text NOT NULL CHECK (custodian IN ('hot', 'cold')),
    provider text NOT NULL CHECK (provider IN ('vercel-blob', 's3-compatible')),
    object_key text NOT NULL,
    payload_sha256 text NOT NULL,
    byte_count bigint NOT NULL CHECK (byte_count >= 0),
    etag text NOT NULL,
    version_id text NULL,
    location_json jsonb NOT NULL,
    verified_at timestamptz NOT NULL,
    FOREIGN KEY (authority_receipt_id, receipt_kind)
      REFERENCES helix_v1_receipt_registry(receipt_id, receipt_kind),
    UNIQUE (authority_receipt_id, custodian)
  )`,
  `CREATE TABLE IF NOT EXISTS helix_v1_recoveries (
    recovery_order bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    receipt_id text NOT NULL UNIQUE,
    receipt_kind text NOT NULL DEFAULT 'recovery' CHECK (receipt_kind = 'recovery'),
    object_sha256 text NOT NULL REFERENCES helix_v1_objects(object_sha256),
    prior_chain_head text NOT NULL,
    chain_head text NOT NULL,
    recovery_json jsonb NOT NULL,
    recovered_at timestamptz NOT NULL,
    FOREIGN KEY (receipt_id, receipt_kind)
      REFERENCES helix_v1_receipt_registry(receipt_id, receipt_kind),
    UNIQUE (object_sha256, chain_head)
  )`,
  `CREATE OR REPLACE FUNCTION helix_v1_register(
    p_object_sha256 text,
    p_byte_count bigint,
    p_media_type text,
    p_semantic_role text,
    p_run_id text,
    p_generation integer,
    p_parent_object_sha256 text,
    p_chain_head text,
    p_identity_json jsonb,
    p_binding_json jsonb,
    p_registered_at timestamptz
  ) RETURNS text LANGUAGE plpgsql AS $$
  BEGIN
    INSERT INTO helix_v1_objects (
      object_sha256, byte_count, media_type, semantic_role, run_id,
      generation, parent_object_sha256, state, chain_head, identity_json,
      hot_json, cold_json, created_at, updated_at
    ) VALUES (
      p_object_sha256, p_byte_count, p_media_type, p_semantic_role, p_run_id,
      p_generation, p_parent_object_sha256, 'REGISTERED', p_chain_head,
      p_identity_json, NULL, NULL, p_registered_at, p_registered_at
    ) ON CONFLICT DO NOTHING;

    IF NOT FOUND THEN
      RETURN 'EXISTING';
    END IF;

    INSERT INTO helix_v1_semantic_bindings (
      object_sha256, semantic_role, run_id, generation,
      parent_object_sha256, binding_json, bound_at
    ) VALUES (
      p_object_sha256, p_semantic_role, p_run_id, p_generation,
      p_parent_object_sha256, p_binding_json, p_registered_at
    );
    RETURN 'CREATED';
  END
  $$`,
  `CREATE OR REPLACE FUNCTION helix_v1_compare_and_append(
    p_object_sha256 text,
    p_expected_chain_head text,
    p_next_chain_head text,
    p_next_state text,
    p_next_identity_json jsonb,
    p_transition_receipt_id text,
    p_transition_json jsonb,
    p_hot_json jsonb,
    p_cold_json jsonb,
    p_issued_at timestamptz
  ) RETURNS text LANGUAGE plpgsql AS $$
  DECLARE
    stored_chain_head text;
    stored_state text;
    legal boolean;
  BEGIN
    SELECT chain_head, state
      INTO stored_chain_head, stored_state
      FROM helix_v1_objects
      WHERE object_sha256 = p_object_sha256
      FOR UPDATE;

    IF NOT FOUND THEN
      RETURN 'OBJECT_MISSING';
    END IF;
    IF stored_chain_head <> p_expected_chain_head THEN
      RETURN 'STALE_CHAIN_HEAD';
    END IF;
    IF EXISTS (
      SELECT 1 FROM helix_v1_receipt_registry WHERE receipt_id = p_transition_receipt_id
    ) THEN
      RETURN 'DUPLICATE_RECEIPT';
    END IF;

    legal := CASE stored_state
      WHEN 'REGISTERED' THEN p_next_state IN ('REMOTE_ONLY', 'MATERIALIZING', 'MATERIALIZED_VERIFIED', 'DEGRADED', 'QUARANTINED', 'RETIRED')
      WHEN 'REMOTE_ONLY' THEN p_next_state IN ('MATERIALIZING', 'MATERIALIZED_VERIFIED', 'DEGRADED', 'QUARANTINED', 'RETIRED')
      WHEN 'MATERIALIZING' THEN p_next_state IN ('MATERIALIZED_VERIFIED', 'DEGRADED', 'QUARANTINED')
      WHEN 'MATERIALIZED_VERIFIED' THEN p_next_state IN ('REMOTE_ONLY', 'DEGRADED', 'QUARANTINED', 'RETIRED')
      WHEN 'DEGRADED' THEN p_next_state IN ('MATERIALIZING', 'MATERIALIZED_VERIFIED', 'QUARANTINED', 'RETIRED')
      WHEN 'QUARANTINED' THEN p_next_state = 'RETIRED'
      ELSE false
    END;
    IF NOT legal THEN
      RETURN 'ILLEGAL_TRANSITION';
    END IF;

    INSERT INTO helix_v1_receipt_registry (
      receipt_id, object_sha256, receipt_kind, recorded_at
    ) VALUES (
      p_transition_receipt_id, p_object_sha256, 'transition', p_issued_at
    );

    UPDATE helix_v1_objects
    SET
      state = p_next_state,
      chain_head = p_next_chain_head,
      identity_json = p_next_identity_json,
      hot_json = p_hot_json,
      cold_json = p_cold_json,
      updated_at = p_issued_at
    WHERE object_sha256 = p_object_sha256;

    INSERT INTO helix_v1_transitions (
      receipt_id, object_sha256, prior_chain_head, chain_head,
      from_state, to_state, transition_json, issued_at
    ) VALUES (
      p_transition_receipt_id,
      p_object_sha256,
      p_expected_chain_head,
      p_next_chain_head,
      p_transition_json->>'from_state',
      p_next_state,
      p_transition_json,
      p_issued_at
    );

    IF p_hot_json IS NOT NULL THEN
      INSERT INTO helix_v1_locations (
        object_sha256, authority_receipt_id, receipt_kind, custodian, provider,
        object_key, payload_sha256, byte_count, etag, version_id,
        location_json, verified_at
      ) VALUES (
        p_object_sha256, p_transition_receipt_id, 'transition', 'hot', p_hot_json->>'provider',
        p_hot_json->>'object_key', p_hot_json->>'payload_sha256',
        (p_hot_json->>'byte_count')::bigint, p_hot_json->>'etag',
        p_hot_json->>'version_id', p_hot_json,
        (p_hot_json->>'verified_at')::timestamptz
      );
    END IF;
    IF p_cold_json IS NOT NULL THEN
      INSERT INTO helix_v1_locations (
        object_sha256, authority_receipt_id, receipt_kind, custodian, provider,
        object_key, payload_sha256, byte_count, etag, version_id,
        location_json, verified_at
      ) VALUES (
        p_object_sha256, p_transition_receipt_id, 'transition', 'cold', p_cold_json->>'provider',
        p_cold_json->>'object_key', p_cold_json->>'payload_sha256',
        (p_cold_json->>'byte_count')::bigint, p_cold_json->>'etag',
        p_cold_json->>'version_id', p_cold_json,
        (p_cold_json->>'verified_at')::timestamptz
      );
    END IF;
    RETURN 'COMMITTED';
  END
  $$`,
  `CREATE OR REPLACE FUNCTION helix_v1_append_recovery(
    p_object_sha256 text,
    p_expected_chain_head text,
    p_next_chain_head text,
    p_next_identity_json jsonb,
    p_recovery_receipt_id text,
    p_recovery_json jsonb,
    p_source_json jsonb,
    p_restored_json jsonb,
    p_recovered_at timestamptz
  ) RETURNS text LANGUAGE plpgsql AS $$
  DECLARE
    stored_chain_head text;
    stored_state text;
  BEGIN
    SELECT chain_head, state
      INTO stored_chain_head, stored_state
      FROM helix_v1_objects
      WHERE object_sha256 = p_object_sha256
      FOR UPDATE;

    IF NOT FOUND THEN
      RETURN 'OBJECT_MISSING';
    END IF;
    IF stored_chain_head <> p_expected_chain_head THEN
      RETURN 'STALE_CHAIN_HEAD';
    END IF;
    IF EXISTS (
      SELECT 1 FROM helix_v1_receipt_registry WHERE receipt_id = p_recovery_receipt_id
    ) THEN
      RETURN 'DUPLICATE_RECEIPT';
    END IF;
    IF stored_state NOT IN ('REMOTE_ONLY', 'MATERIALIZING', 'DEGRADED') THEN
      RETURN 'ILLEGAL_TRANSITION';
    END IF;

    INSERT INTO helix_v1_receipt_registry (
      receipt_id, object_sha256, receipt_kind, recorded_at
    ) VALUES (
      p_recovery_receipt_id, p_object_sha256, 'recovery', p_recovered_at
    );

    UPDATE helix_v1_objects
    SET
      state = 'MATERIALIZED_VERIFIED',
      chain_head = p_next_chain_head,
      identity_json = p_next_identity_json,
      hot_json = p_restored_json,
      cold_json = p_source_json,
      updated_at = p_recovered_at
    WHERE object_sha256 = p_object_sha256;

    INSERT INTO helix_v1_recoveries (
      receipt_id, object_sha256, prior_chain_head, chain_head,
      recovery_json, recovered_at
    ) VALUES (
      p_recovery_receipt_id,
      p_object_sha256,
      p_expected_chain_head,
      p_next_chain_head,
      p_recovery_json,
      p_recovered_at
    );

    INSERT INTO helix_v1_locations (
      object_sha256, authority_receipt_id, receipt_kind, custodian, provider,
      object_key, payload_sha256, byte_count, etag, version_id,
      location_json, verified_at
    ) VALUES (
      p_object_sha256, p_recovery_receipt_id, 'recovery', 'cold', p_source_json->>'provider',
      p_source_json->>'object_key', p_source_json->>'payload_sha256',
      (p_source_json->>'byte_count')::bigint, p_source_json->>'etag',
      p_source_json->>'version_id', p_source_json,
      (p_source_json->>'verified_at')::timestamptz
    );

    INSERT INTO helix_v1_locations (
      object_sha256, authority_receipt_id, receipt_kind, custodian, provider,
      object_key, payload_sha256, byte_count, etag, version_id,
      location_json, verified_at
    ) VALUES (
      p_object_sha256, p_recovery_receipt_id, 'recovery', 'hot', p_restored_json->>'provider',
      p_restored_json->>'object_key', p_restored_json->>'payload_sha256',
      (p_restored_json->>'byte_count')::bigint, p_restored_json->>'etag',
      p_restored_json->>'version_id', p_restored_json,
      (p_restored_json->>'verified_at')::timestamptz
    );
    RETURN 'COMMITTED';
  END
  $$`,
  `CREATE OR REPLACE FUNCTION helix_v1_reject_evidence_mutation()
  RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
  END
  $$`,
  `DROP TRIGGER IF EXISTS helix_v1_transitions_append_only ON helix_v1_transitions`,
  `CREATE TRIGGER helix_v1_transitions_append_only
  BEFORE UPDATE OR DELETE ON helix_v1_transitions
  FOR EACH ROW EXECUTE FUNCTION helix_v1_reject_evidence_mutation()`,
  `DROP TRIGGER IF EXISTS helix_v1_receipt_registry_append_only ON helix_v1_receipt_registry`,
  `CREATE TRIGGER helix_v1_receipt_registry_append_only
  BEFORE UPDATE OR DELETE ON helix_v1_receipt_registry
  FOR EACH ROW EXECUTE FUNCTION helix_v1_reject_evidence_mutation()`,
  `DROP TRIGGER IF EXISTS helix_v1_semantic_bindings_append_only ON helix_v1_semantic_bindings`,
  `CREATE TRIGGER helix_v1_semantic_bindings_append_only
  BEFORE UPDATE OR DELETE ON helix_v1_semantic_bindings
  FOR EACH ROW EXECUTE FUNCTION helix_v1_reject_evidence_mutation()`,
  `DROP TRIGGER IF EXISTS helix_v1_locations_append_only ON helix_v1_locations`,
  `CREATE TRIGGER helix_v1_locations_append_only
  BEFORE UPDATE OR DELETE ON helix_v1_locations
  FOR EACH ROW EXECUTE FUNCTION helix_v1_reject_evidence_mutation()`,
  `DROP TRIGGER IF EXISTS helix_v1_recoveries_append_only ON helix_v1_recoveries`,
  `CREATE TRIGGER helix_v1_recoveries_append_only
  BEFORE UPDATE OR DELETE ON helix_v1_recoveries
  FOR EACH ROW EXECUTE FUNCTION helix_v1_reject_evidence_mutation()`,
] as const;

const READ_OBJECT_SQL = `
  SELECT
    o.identity_json,
    o.hot_json,
    o.cold_json,
    COALESCE((
      SELECT jsonb_agg(t.transition_json ORDER BY t.transition_order)
      FROM helix_v1_transitions t
      WHERE t.object_sha256 = o.object_sha256
    ), '[]'::jsonb) AS transitions,
    COALESCE((
      SELECT jsonb_agg(r.recovery_json ORDER BY r.recovery_order)
      FROM helix_v1_recoveries r
      WHERE r.object_sha256 = o.object_sha256
    ), '[]'::jsonb) AS recoveries
  FROM helix_v1_objects o
  WHERE o.object_sha256 = $1
`;

const LIST_OBJECTS_SQL = `
  SELECT object_sha256
  FROM helix_v1_objects
  WHERE ($1::text IS NULL OR object_sha256 > $1::text)
  ORDER BY object_sha256 ASC
  LIMIT $2::integer
`;

const REGISTER_SQL = `
  SELECT helix_v1_register(
    $1, $2::bigint, $3, $4, $5, $6::integer, $7,
    $8, $9::jsonb, $10::jsonb, $11::timestamptz
  ) AS result
`;

const COMPARE_AND_APPEND_SQL = `
  SELECT helix_v1_compare_and_append(
    $1, $2, $3, $4, $5::jsonb, $6, $7::jsonb,
    $8::jsonb, $9::jsonb, $10::timestamptz
  ) AS result
`;

const APPEND_RECOVERY_SQL = `
  SELECT helix_v1_append_recovery(
    $1, $2, $3, $4::jsonb, $5, $6::jsonb,
    $7::jsonb, $8::jsonb, $9::timestamptz
  ) AS result
`;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function jsonValue(value: unknown): unknown {
  return typeof value === "string" ? JSON.parse(value) : value;
}

function parseRecord(row: Record<string, unknown>): StoredHelixObject {
  const transitionsRaw = jsonValue(row.transitions);
  const recoveriesRaw = jsonValue(row.recoveries);
  if (!Array.isArray(transitionsRaw) || !Array.isArray(recoveriesRaw)) {
    throw new TypeError("Helix durable history must be JSON arrays");
  }
  return deepFreeze({
    identity: HelixObjectIdentitySchema.parse(jsonValue(row.identity_json)),
    hot: row.hot_json == null ? null : HelixLocationReceiptSchema.parse(jsonValue(row.hot_json)),
    cold: row.cold_json == null ? null : HelixLocationReceiptSchema.parse(jsonValue(row.cold_json)),
    transitions: transitionsRaw.map((receipt): HelixTransitionReceipt => (
      HelixTransitionReceiptSchema.parse(receipt)
    )),
    recoveries: recoveriesRaw.map((receipt): HelixRecoveryReceipt => (
      HelixRecoveryReceiptSchema.parse(receipt)
    )),
  });
}

export class NeonHelixIdentityStore implements HelixIdentityStore, HelixIdentityCatalog {
  readonly durability = "durable" as const;

  constructor(
    private readonly query: HelixSqlQuery,
    private readonly migrateQuery: HelixSqlQuery = query,
  ) {}

  static fromConnectionString(connectionString: string): NeonHelixIdentityStore {
    const sql = neon(connectionString);
    const query: HelixSqlQuery = async (statement, parameters = []) => (
      await sql.query(statement, [...parameters]) as Record<string, unknown>[]
    );
    return new NeonHelixIdentityStore(query);
  }

  async migrate(): Promise<void> {
    for (const statement of HELIX_SCHEMA_STATEMENTS) {
      await this.migrateQuery(statement);
    }
  }

  async register(command: HelixRegisterCommand): Promise<HelixRegisterResult> {
    const candidate = createRegisteredObject(command);
    const identity = candidate.identity;
    const rows = await this.query(REGISTER_SQL, [
      identity.object_sha256,
      identity.byte_count,
      identity.media_type,
      identity.semantic_role,
      identity.run_id,
      identity.generation,
      identity.parent_object_sha256,
      identity.chain_head,
      JSON.stringify(identity),
      JSON.stringify(command.metadata),
      identity.created_at,
    ]);
    if (rows[0]?.result === "CREATED") {
      return { status: "CREATED", record: deepFreeze(structuredClone(candidate)) };
    }
    if (rows[0]?.result !== "EXISTING") {
      throw new Error("Helix durable registration returned an unknown status");
    }
    const current = await this.read(identity.object_sha256);
    if (!current) throw new Error("Helix registration conflict lost its object row");
    return registrationMatches(current, command)
      ? { status: "EXISTING", record: current }
      : { status: "CONFLICT", record: null };
  }

  async read(objectSha256: string): Promise<StoredHelixObject | null> {
    const digest = HelixDigestSchema.parse(objectSha256);
    const rows = await this.query(READ_OBJECT_SQL, [digest]);
    return rows.length === 0 ? null : parseRecord(rows[0]);
  }

  async listPage(request: HelixIdentityCatalogRequest): Promise<HelixIdentityCatalogPage> {
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) {
      throw new TypeError("Helix authority page limit must be between 1 and 100");
    }
    const after = request.afterObjectSha256 === null
      ? null
      : HelixDigestSchema.parse(request.afterObjectSha256);
    const rows = await this.query(LIST_OBJECTS_SQL, [after, request.limit + 1]);
    const selected = rows.slice(0, request.limit).map((row) => HelixDigestSchema.parse(row.object_sha256));
    const records = await Promise.all(selected.map(async (digest) => {
      const record = await this.read(digest);
      if (!record) throw new Error("Helix object vanished during catalog read");
      return record;
    }));
    return {
      records,
      nextCursor: rows.length > request.limit ? selected.at(-1) ?? null : null,
    };
  }

  async compareAndSwap(command: HelixTransitionCommand): Promise<HelixTransitionResult> {
    const current = await this.read(command.objectSha256);
    if (!current) return "OBJECT_MISSING";
    if (current.identity.chain_head !== command.expectedChainHead) return "STALE_CHAIN_HEAD";
    if ([...current.transitions, ...current.recoveries]
      .some((receipt) => receipt.receipt_id === command.transition.receipt_id)) {
      return "DUPLICATE_RECEIPT";
    }
    const invalid = validateTransitionCommand(current, command);
    if (invalid) return invalid;
    const rows = await this.query(COMPARE_AND_APPEND_SQL, [
      command.objectSha256,
      command.expectedChainHead,
      command.nextIdentity.chain_head,
      command.nextIdentity.state,
      JSON.stringify(command.nextIdentity),
      command.transition.receipt_id,
      JSON.stringify(command.transition),
      command.transition.hot ? JSON.stringify(command.transition.hot) : null,
      command.transition.cold ? JSON.stringify(command.transition.cold) : null,
      command.transition.issued_at,
    ]);
    const result = rows[0]?.result;
    if (result === "COMMITTED"
      || result === "OBJECT_MISSING"
      || result === "STALE_CHAIN_HEAD"
      || result === "DUPLICATE_RECEIPT"
      || result === "ILLEGAL_TRANSITION") {
      return result;
    }
    throw new Error("Helix durable CAS returned an unknown status");
  }

  async appendRecovery(command: HelixRecoveryCommand): Promise<HelixRecoveryResult> {
    const current = await this.read(command.objectSha256);
    if (!current) return "OBJECT_MISSING";
    if (current.identity.chain_head !== command.expectedChainHead) return "STALE_CHAIN_HEAD";
    if ([...current.transitions, ...current.recoveries]
      .some((receipt) => receipt.receipt_id === command.recovery.receipt_id)) {
      return "DUPLICATE_RECEIPT";
    }
    const invalid = validateRecoveryCommand(current, command);
    if (invalid) return invalid;
    const rows = await this.query(APPEND_RECOVERY_SQL, [
      command.objectSha256,
      command.expectedChainHead,
      command.nextIdentity.chain_head,
      JSON.stringify(command.nextIdentity),
      command.recovery.receipt_id,
      JSON.stringify(command.recovery),
      JSON.stringify(command.recovery.source_location),
      JSON.stringify(command.recovery.restored_location),
      command.recovery.recovered_at,
    ]);
    const result = rows[0]?.result;
    if (result === "COMMITTED"
      || result === "OBJECT_MISSING"
      || result === "STALE_CHAIN_HEAD"
      || result === "DUPLICATE_RECEIPT"
      || result === "ILLEGAL_TRANSITION") {
      return result;
    }
    throw new Error("Helix durable recovery append returned an unknown status");
  }
}
