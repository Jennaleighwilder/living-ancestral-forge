import { z } from "zod";

export const MURDER_RULES_SHA256 =
  "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2" as const;

export const ROOM_TUMBLERS = {
  1: [1, 2, 3, 4, 5],
  2: [6, 7, 8, 9, 10],
  3: [11, 12, 13, 14, 15],
  4: [16, 17, 18, 19, 20],
  5: [21, 22, 23, 24, 25],
  6: [26, 27, 28, 29, 30, 31, 32],
  7: [33],
} as const;

export const CONDUCTOR_STATES = ["SILENCE", "DISCORD", "HARMONY"] as const;

const DigestSchema = z.string().regex(/^[0-9a-f]{64}$/);
const Sha256IdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const TimestampSchema = z.iso.datetime({ offset: true });
const RoomSchema = z.number().int().min(1).max(7);
const TumblerSchema = z.number().int().min(1).max(33);

export const MurderVerificationKeySchema = z.strictObject({
  key_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  algorithm: z.literal("Ed25519"),
  spki_base64: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),
});

const SignedReceiptFields = {
  schema: z.literal("murder.receipt/v1"),
  session_id: Sha256IdSchema,
  run_id: Sha256IdSchema,
  prior_chain_head: DigestSchema,
  chain_head: DigestSchema,
  kernel_sha256: DigestSchema,
  rules_sha256: z.literal(MURDER_RULES_SHA256),
  issued_at: TimestampSchema,
  key_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  signature: z.string().regex(/^[0-9a-f]{128}$/),
};

export const MurderSessionSchema = z.strictObject({
  schema: z.literal("murder.session/v1"),
  session_id: Sha256IdSchema,
  run_id: Sha256IdSchema,
  state: z.enum([
    "COMMISSIONED",
    "ROOM_ACTIVE",
    "ROOM_ADMITTED",
    "LOCKJAW",
    "CONDUCTING",
    "SEALED",
    "ABORTED",
  ]),
  active_room: RoomSchema.nullable(),
  strikes: z.tuple([
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
  ]),
  chain_head: DigestSchema,
  admitted_receipt_ids: z.array(Sha256IdSchema).max(7),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});

export const MurderAttemptSchema = z.strictObject({
  schema: z.literal("murder.attempt/v1"),
  session_id: Sha256IdSchema,
  run_id: Sha256IdSchema,
  room: RoomSchema,
  attempt: z.number().int().positive(),
  nonce: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  prior_chain_head: DigestSchema,
  input_sha256: DigestSchema,
  claimed_outputs_sha256: z.array(DigestSchema).min(1).max(7),
  verified_event_ids: z.array(Sha256IdSchema).min(1),
});

export const MurderRoomReceiptSchema = z.strictObject({
  ...SignedReceiptFields,
  receipt_id: Sha256IdSchema,
  room: RoomSchema,
  attempt: z.number().int().positive(),
  outcome: z.enum(["ADMITTED", "SCAR", "LOCKJAW", "ABORTED"]),
  strikes: z.number().int().nonnegative(),
  tumbler_labels: z.array(TumblerSchema).min(1).max(7),
  input_sha256: DigestSchema,
  output_sha256: DigestSchema,
  verified_event_ids: z.array(Sha256IdSchema).min(1),
  forge_replay_checksum: DigestSchema,
  forge_event_chain_head: DigestSchema,
  next_room: RoomSchema.nullable(),
  scramble_commitment_sha256: DigestSchema.nullable(),
});

export const MurderRecoveryReceiptSchema = z.strictObject({
  ...SignedReceiptFields,
  receipt_id: Sha256IdSchema,
  room: RoomSchema,
  recovery_pattern: z.tuple([z.literal("C"), z.literal("E"), z.literal("G")]),
  strikes_preserved: z.number().int().min(3),
  outcome: z.literal("ROOM_ACTIVE"),
});

export const ConductorReceiptSchema = z.strictObject({
  ...SignedReceiptFields,
  receipt_id: Sha256IdSchema,
  verdict: z.enum(CONDUCTOR_STATES),
  room_receipt_ids: z.array(Sha256IdSchema).length(6),
  tumbler_transcript_sha256: DigestSchema,
  forge_bundle_sha256: DigestSchema,
  mirror_dossier_sha256: DigestSchema,
  proof_layer_sha256: z.array(DigestSchema).length(5),
  gift_manifest_sha256: DigestSchema,
  forge_replay_checksum: DigestSchema,
  forge_event_chain_head: DigestSchema,
});

export const SignedMurderReceiptSchema = z.union([
  MurderRoomReceiptSchema,
  MurderRecoveryReceiptSchema,
  ConductorReceiptSchema,
]);

export const SensoryRenderReceiptSchema = z.strictObject({
  ...SignedReceiptFields,
  receipt_id: Sha256IdSchema,
  authority_receipt_id: Sha256IdSchema,
  event_id: Sha256IdSchema,
  cue_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  cue_state: z.enum([
    "ADMITTED",
    "SCAR",
    "LOCKJAW",
    "RECOVERY",
    "SILENCE",
    "DISCORD",
    "HARMONY",
  ]),
  audio_asset_sha256: z.array(DigestSchema),
  video_asset_sha256: z.array(DigestSchema),
  asset_manifest_sha256: DigestSchema,
  presentation_only: z.literal(true),
  evidence_authority: z.literal(false),
  unlock_authority: z.literal(false),
  rendered_at: TimestampSchema,
});

export type MurderSession = z.infer<typeof MurderSessionSchema>;
export type MurderAttempt = z.infer<typeof MurderAttemptSchema>;
export type MurderRoomReceipt = z.infer<typeof MurderRoomReceiptSchema>;
export type MurderRecoveryReceipt = z.infer<typeof MurderRecoveryReceiptSchema>;
export type ConductorReceipt = z.infer<typeof ConductorReceiptSchema>;
export type SignedMurderReceipt = z.infer<typeof SignedMurderReceiptSchema>;
export type SensoryRenderReceipt = z.infer<typeof SensoryRenderReceiptSchema>;
export type MurderVerificationKey = z.infer<typeof MurderVerificationKeySchema>;
