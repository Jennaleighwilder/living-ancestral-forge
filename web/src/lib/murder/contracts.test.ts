import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  CONDUCTOR_STATES,
  MURDER_RULES_SHA256,
  ROOM_TUMBLERS,
  ConductorReceiptSchema,
  MurderAttemptSchema,
  MurderRecoveryReceiptSchema,
  MurderRoomReceiptSchema,
  MurderSessionSchema,
  SensoryRenderReceiptSchema,
} from "./contracts";

const DIGEST = "a".repeat(64);
const ID = `sha256:${DIGEST}`;

function signedFields() {
  return {
    schema: "murder.receipt/v1" as const,
    session_id: ID,
    run_id: ID,
    prior_chain_head: DIGEST,
    chain_head: "b".repeat(64),
    kernel_sha256: "c".repeat(64),
    rules_sha256: MURDER_RULES_SHA256,
    issued_at: "2026-12-05T12:00:00.000Z",
    key_id: "murder-ed25519-v1",
    signature: "d".repeat(128),
  };
}

describe("full Murder kernel contracts", () => {
  it("pins the byte-exact 33 Voices catalog", () => {
    const source = readFileSync(
      resolve(process.cwd(), "../kernel/rules/voice-rules-v2.json"),
    );
    const catalog = JSON.parse(source.toString("utf8")) as {
      schema: string;
      rules: Array<{ label: number; rule_id: string }>;
    };

    expect(createHash("sha256").update(source).digest("hex")).toBe(MURDER_RULES_SHA256);
    expect(catalog.schema).toBe("voices-lab.rules.v2");
    expect(catalog.rules).toHaveLength(33);
    expect(new Set(catalog.rules.map((rule) => rule.label)).size).toBe(33);
    expect(catalog.rules.map((rule) => rule.label)).toEqual(
      Array.from({ length: 33 }, (_, index) => index + 1),
    );
  });

  it("maps all tumblers to seven rooms exactly once", () => {
    expect(ROOM_TUMBLERS).toEqual({
      1: [1, 2, 3, 4, 5],
      2: [6, 7, 8, 9, 10],
      3: [11, 12, 13, 14, 15],
      4: [16, 17, 18, 19, 20],
      5: [21, 22, 23, 24, 25],
      6: [26, 27, 28, 29, 30, 31, 32],
      7: [33],
    });
    expect(Object.values(ROOM_TUMBLERS).flat()).toEqual(
      Array.from({ length: 33 }, (_, index) => index + 1),
    );
  });

  it("accepts the complete session state and rejects unknown authority fields", () => {
    const session = {
      schema: "murder.session/v1",
      session_id: ID,
      run_id: ID,
      state: "ROOM_ACTIVE",
      active_room: 1,
      strikes: [0, 0, 0, 0, 0, 0, 0],
      chain_head: DIGEST,
      admitted_receipt_ids: [],
      created_at: "2026-12-05T12:00:00.000Z",
      updated_at: "2026-12-05T12:00:00.000Z",
    };
    expect(MurderSessionSchema.parse(session)).toEqual(session);
    expect(MurderSessionSchema.safeParse({ ...session, client_can_unlock: true }).success).toBe(false);
  });

  it("validates attempts and rejects skipped-room or malformed values", () => {
    const attempt = {
      schema: "murder.attempt/v1",
      session_id: ID,
      run_id: ID,
      room: 3,
      attempt: 2,
      nonce: "attempt-0002",
      prior_chain_head: DIGEST,
      input_sha256: "b".repeat(64),
      claimed_outputs_sha256: ["c".repeat(64)],
      verified_event_ids: [ID],
    };
    expect(MurderAttemptSchema.parse(attempt)).toEqual(attempt);
    expect(MurderAttemptSchema.safeParse({ ...attempt, room: 8 }).success).toBe(false);
    expect(MurderAttemptSchema.safeParse({ ...attempt, attempt: 0 }).success).toBe(false);
    expect(MurderAttemptSchema.safeParse({ ...attempt, server_secret: "leak" }).success).toBe(false);
  });

  it("validates immutable room and recovery receipts", () => {
    const roomReceipt = {
      ...signedFields(),
      receipt_id: ID,
      room: 1,
      attempt: 1,
      outcome: "ADMITTED",
      strikes: 0,
      tumbler_labels: [1, 2, 3, 4, 5],
      input_sha256: "d".repeat(64),
      output_sha256: "e".repeat(64),
      verified_event_ids: [ID],
      forge_replay_checksum: "6".repeat(64),
      forge_event_chain_head: "7".repeat(64),
      next_room: 2,
      scramble_commitment_sha256: null,
    };
    expect(MurderRoomReceiptSchema.parse(roomReceipt)).toEqual(roomReceipt);
    expect(MurderRoomReceiptSchema.safeParse({ ...roomReceipt, strikes: -1 }).success).toBe(false);

    const recovery = {
      ...signedFields(),
      receipt_id: ID,
      room: 4,
      recovery_pattern: ["C", "E", "G"],
      strikes_preserved: 3,
      outcome: "ROOM_ACTIVE",
    };
    expect(MurderRecoveryReceiptSchema.parse(recovery)).toEqual(recovery);
    expect(MurderRecoveryReceiptSchema.safeParse({ ...recovery, strikes_preserved: 0 }).success).toBe(false);
  });

  it("permits only the three Conductor verdicts and binds all proof inputs", () => {
    expect(CONDUCTOR_STATES).toEqual(["SILENCE", "DISCORD", "HARMONY"]);
    const receipt = {
      ...signedFields(),
      receipt_id: ID,
      verdict: "HARMONY",
      room_receipt_ids: Array.from({ length: 6 }, () => ID),
      tumbler_transcript_sha256: "e".repeat(64),
      forge_bundle_sha256: "f".repeat(64),
      mirror_dossier_sha256: "1".repeat(64),
      proof_layer_sha256: Array.from({ length: 5 }, () => "2".repeat(64)),
      gift_manifest_sha256: "3".repeat(64),
      forge_replay_checksum: "6".repeat(64),
      forge_event_chain_head: "7".repeat(64),
    };
    expect(ConductorReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(ConductorReceiptSchema.safeParse({ ...receipt, verdict: "SUCCESS" }).success).toBe(false);
    expect(ConductorReceiptSchema.safeParse({ ...receipt, room_receipt_ids: receipt.room_receipt_ids.slice(1) }).success).toBe(false);
  });

  it("binds sensory output to an admitted receipt without granting authority", () => {
    const renderReceipt = {
      ...signedFields(),
      receipt_id: ID,
      authority_receipt_id: ID,
      event_id: ID,
      cue_id: "room-01-admitted",
      cue_state: "ADMITTED",
      audio_asset_sha256: ["e".repeat(64)],
      video_asset_sha256: ["f".repeat(64)],
      asset_manifest_sha256: "8".repeat(64),
      presentation_only: true,
      evidence_authority: false,
      unlock_authority: false,
      rendered_at: "2026-12-05T12:00:01.000Z",
    };
    expect(SensoryRenderReceiptSchema.parse(renderReceipt)).toEqual(renderReceipt);
    expect(SensoryRenderReceiptSchema.safeParse({ ...renderReceipt, unlocks_room: 2 }).success).toBe(false);
  });
});
