import { neon } from "@neondatabase/serverless";

import type {
  MurderCompareAndSwap,
  MurderCompareAndSwapResult,
  MurderCreateResult,
  MurderRateLimitRequest,
  MurderRateLimitResult,
  MurderSensoryAppendResult,
  MurderStore,
  SignedMurderReceipt,
  StoredMurderSession,
} from "./store";
import { assertMurderAppendInvariants } from "./store";

type SqlRow = Record<string, unknown>;
export type MurderSqlQuery = (
  statement: string,
  parameters?: readonly unknown[],
) => Promise<readonly SqlRow[]>;

export const MURDER_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS murder_v1_sessions (
    session_id text PRIMARY KEY,
    run_id text NOT NULL,
    chain_head char(64) NOT NULL,
    kernel_session_json jsonb NOT NULL,
    public_session_json jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS murder_v1_receipts (
    receipt_order bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    receipt_id text NOT NULL UNIQUE,
    session_id text NOT NULL REFERENCES murder_v1_sessions(session_id),
    prior_chain_head char(64) NOT NULL,
    chain_head char(64) NOT NULL,
    receipt_json jsonb NOT NULL,
    issued_at timestamptz NOT NULL,
    UNIQUE (session_id, chain_head)
  )`,
  `CREATE TABLE IF NOT EXISTS murder_v1_nonces (
    session_id text NOT NULL REFERENCES murder_v1_sessions(session_id),
    nonce_digest char(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, nonce_digest)
  )`,
  `CREATE TABLE IF NOT EXISTS murder_v1_sensory_receipts (
    render_order bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    receipt_id text NOT NULL UNIQUE,
    session_id text NOT NULL REFERENCES murder_v1_sessions(session_id),
    authority_receipt_id text NOT NULL REFERENCES murder_v1_receipts(receipt_id),
    asset_manifest_sha256 char(64) NOT NULL,
    receipt_json jsonb NOT NULL,
    rendered_at timestamptz NOT NULL,
    UNIQUE (session_id, authority_receipt_id, asset_manifest_sha256)
  )`,
  `CREATE TABLE IF NOT EXISTS murder_v1_rate_limits (
    key_digest char(64) NOT NULL,
    window_start_epoch_seconds bigint NOT NULL,
    hits integer NOT NULL CHECK (hits > 0),
    PRIMARY KEY (key_digest, window_start_epoch_seconds)
  )`,
  `CREATE OR REPLACE FUNCTION murder_v1_compare_and_append(
    p_session_id text,
    p_expected_chain_head text,
    p_nonce_digest text,
    p_next_chain_head text,
    p_kernel_session_json jsonb,
    p_public_session_json jsonb,
    p_updated_at timestamptz,
    p_receipt_id text,
    p_receipt_json jsonb
  ) RETURNS text LANGUAGE plpgsql AS $$
  DECLARE
    stored_chain_head text;
  BEGIN
    SELECT chain_head::text
      INTO stored_chain_head
      FROM murder_v1_sessions
      WHERE session_id = p_session_id
      FOR UPDATE;

    IF NOT FOUND THEN
      RETURN 'SESSION_MISSING';
    END IF;
    IF stored_chain_head <> p_expected_chain_head THEN
      RETURN 'STALE_CHAIN_HEAD';
    END IF;
    IF p_nonce_digest IS NOT NULL AND EXISTS (
      SELECT 1 FROM murder_v1_nonces
      WHERE session_id = p_session_id AND nonce_digest = p_nonce_digest
    ) THEN
      RETURN 'REPLAYED_NONCE';
    END IF;

    IF p_nonce_digest IS NOT NULL THEN
      INSERT INTO murder_v1_nonces (session_id, nonce_digest)
      VALUES (p_session_id, p_nonce_digest);
    END IF;

    UPDATE murder_v1_sessions
    SET
      chain_head = p_next_chain_head,
      kernel_session_json = p_kernel_session_json,
      public_session_json = p_public_session_json,
      updated_at = p_updated_at
    WHERE session_id = p_session_id;

    INSERT INTO murder_v1_receipts (
      receipt_id,
      session_id,
      prior_chain_head,
      chain_head,
      receipt_json,
      issued_at
    ) VALUES (
      p_receipt_id,
      p_session_id,
      p_expected_chain_head,
      p_next_chain_head,
      p_receipt_json,
      p_updated_at
    );
    RETURN 'COMMITTED';
  END
  $$`,
  `CREATE OR REPLACE FUNCTION murder_v1_reject_receipt_mutation()
  RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    RAISE EXCEPTION 'murder_v1_receipts is append-only';
  END
  $$`,
  `DROP TRIGGER IF EXISTS murder_v1_receipts_append_only ON murder_v1_receipts`,
  `CREATE TRIGGER murder_v1_receipts_append_only
  BEFORE UPDATE OR DELETE ON murder_v1_receipts
  FOR EACH ROW EXECUTE FUNCTION murder_v1_reject_receipt_mutation()`,
  `DROP TRIGGER IF EXISTS murder_v1_sensory_receipts_append_only ON murder_v1_sensory_receipts`,
  `CREATE TRIGGER murder_v1_sensory_receipts_append_only
  BEFORE UPDATE OR DELETE ON murder_v1_sensory_receipts
  FOR EACH ROW EXECUTE FUNCTION murder_v1_reject_receipt_mutation()`,
] as const;

const READ_SESSION_SQL = `
  SELECT
    s.kernel_session_json,
    s.public_session_json,
    COALESCE((
      SELECT jsonb_agg(r.receipt_json ORDER BY r.receipt_order)
      FROM murder_v1_receipts r
      WHERE r.session_id = s.session_id
    ), '[]'::jsonb) AS receipts,
    COALESCE((
      SELECT jsonb_agg(sr.receipt_json ORDER BY sr.render_order)
      FROM murder_v1_sensory_receipts sr
      WHERE sr.session_id = s.session_id
    ), '[]'::jsonb) AS sensory_receipts
  FROM murder_v1_sessions s
  WHERE s.session_id = $1
`;

const COMPARE_AND_APPEND_SQL = `
  SELECT murder_v1_compare_and_append(
    $1,
    $2,
    $3,
    $4,
    $5::jsonb,
    $6::jsonb,
    $7::timestamptz,
    $8,
    $9::jsonb
  ) AS result
`;

export class NeonMurderStore implements MurderStore {
  readonly durability = "durable" as const;

  constructor(
    private readonly query: MurderSqlQuery,
    private readonly migrateQuery: MurderSqlQuery = query,
  ) {}

  static fromConnectionString(connectionString: string): NeonMurderStore {
    const sql = neon(connectionString);
    const query: MurderSqlQuery = async (statement, parameters = []) => (
      await sql.query(statement, [...parameters]) as SqlRow[]
    );
    return new NeonMurderStore(query);
  }

  async migrate(): Promise<void> {
    for (const statement of MURDER_SCHEMA_STATEMENTS) {
      await this.migrateQuery(statement);
    }
  }

  async create(record: StoredMurderSession): Promise<MurderCreateResult> {
    const rows = await this.query(`
      INSERT INTO murder_v1_sessions (
        session_id,
        run_id,
        chain_head,
        kernel_session_json,
        public_session_json,
        created_at,
        updated_at
      ) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::timestamptz, $7::timestamptz)
      ON CONFLICT DO NOTHING
      RETURNING session_id
    `, [
      record.kernelSession.session_id,
      record.kernelSession.run_id,
      record.kernelSession.chain_head,
      JSON.stringify(record.kernelSession),
      JSON.stringify(record.publicSession),
      record.createdAt,
      record.updatedAt,
    ]);
    return rows.length === 1 ? "CREATED" : "SESSION_EXISTS";
  }

  async read(sessionId: string): Promise<StoredMurderSession | null> {
    const rows = await this.query(READ_SESSION_SQL, [sessionId]);
    if (rows.length === 0) return null;
    const row = rows[0];
    const publicSession = row.public_session_json as StoredMurderSession["publicSession"];
    return {
      kernelSession: row.kernel_session_json as StoredMurderSession["kernelSession"],
      publicSession,
      receipts: row.receipts as SignedMurderReceipt[],
      sensoryReceipts: row.sensory_receipts as StoredMurderSession["sensoryReceipts"],
      createdAt: publicSession.created_at,
      updatedAt: publicSession.updated_at,
    };
  }

  async appendSensoryReceipt(input: Readonly<{
    sessionId: string;
    receipt: import("../../lib/murder/contracts").SensoryRenderReceipt;
  }>): Promise<MurderSensoryAppendResult> {
    const rows = await this.query(`
      INSERT INTO murder_v1_sensory_receipts (
        receipt_id,
        session_id,
        authority_receipt_id,
        asset_manifest_sha256,
        receipt_json,
        rendered_at
      )
      SELECT $1, $2, $3, $4, $5::jsonb, $6::timestamptz
      WHERE EXISTS (
        SELECT 1 FROM murder_v1_receipts
        WHERE receipt_id = $3 AND session_id = $2
      )
      ON CONFLICT (session_id, authority_receipt_id, asset_manifest_sha256) DO NOTHING
      RETURNING receipt_id
    `, [
      input.receipt.receipt_id,
      input.sessionId,
      input.receipt.authority_receipt_id,
      input.receipt.asset_manifest_sha256,
      JSON.stringify(input.receipt),
      input.receipt.rendered_at,
    ]);
    if (rows.length === 1) return "APPENDED";
    const session = await this.query("SELECT session_id FROM murder_v1_sessions WHERE session_id = $1", [input.sessionId]);
    if (session.length === 0) return "SESSION_MISSING";
    const authority = await this.query(
      "SELECT receipt_id FROM murder_v1_receipts WHERE session_id = $1 AND receipt_id = $2",
      [input.sessionId, input.receipt.authority_receipt_id],
    );
    return authority.length === 0 ? "AUTHORITY_RECEIPT_MISSING" : "ALREADY_EXISTS";
  }

  async compareAndSwap(
    command: MurderCompareAndSwap,
  ): Promise<MurderCompareAndSwapResult> {
    assertMurderAppendInvariants(command);
    const rows = await this.query(COMPARE_AND_APPEND_SQL, [
      command.sessionId,
      command.expectedChainHead,
      command.nonceDigest,
      command.next.kernelSession.chain_head,
      JSON.stringify(command.next.kernelSession),
      JSON.stringify(command.next.publicSession),
      command.next.updatedAt,
      command.receipt.receipt_id,
      JSON.stringify(command.receipt),
    ]);
    const row = rows[0];
    if (!row) throw new Error("Murder durable CAS returned no status row");
    if (row.result === "COMMITTED"
      || row.result === "SESSION_MISSING"
      || row.result === "STALE_CHAIN_HEAD"
      || row.result === "REPLAYED_NONCE") {
      return row.result;
    }
    throw new Error("Murder durable CAS returned an unknown status");
  }

  async consumeRateLimit(
    request: MurderRateLimitRequest,
  ): Promise<MurderRateLimitResult> {
    if (!/^[0-9a-f]{64}$/.test(request.keyDigest)
      || !Number.isSafeInteger(request.windowStartEpochSeconds)
      || !Number.isSafeInteger(request.limit)
      || request.limit < 1) {
      throw new TypeError("invalid Murder rate-limit request");
    }
    const rows = await this.query(`
      INSERT INTO murder_v1_rate_limits (
        key_digest,
        window_start_epoch_seconds,
        hits
      ) VALUES ($1, $2, 1)
      ON CONFLICT (key_digest, window_start_epoch_seconds)
      DO UPDATE SET hits = murder_v1_rate_limits.hits + 1
      WHERE murder_v1_rate_limits.hits < $3
      RETURNING hits
    `, [request.keyDigest, request.windowStartEpochSeconds, request.limit]);
    return rows.length === 1 ? "ALLOWED" : "LIMITED";
  }
}
