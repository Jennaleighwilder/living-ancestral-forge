import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import {
  ConductorReceiptSchema,
  MURDER_RULES_SHA256,
  MurderAttemptSchema,
  MurderRecoveryReceiptSchema,
  MurderRoomReceiptSchema,
  MurderSessionSchema,
  type ConductorReceipt,
  type MurderAttempt,
  type MurderRecoveryReceipt,
  type MurderRoomReceipt,
  type MurderSession,
  type SensoryRenderReceipt,
} from "../../lib/murder/contracts";
import { resolveMurderCue } from "../../lib/murder/cue-resolver";
import { createSensoryRenderReceipt } from "../../lib/murder/render-receipt";
import type { MurderCueState } from "../../lib/media/cue-registry";
import {
  instantiateMurderKernel,
  type MurderKernel,
} from "../../lib/murder/wasm-loader";
import { NeonMurderStore } from "./durable-store";
import {
  createEd25519Signer,
  type MurderReceiptSigner,
} from "./signing";
import { canonicalReceiptBytes } from "../../lib/murder/canonical-json";
import type {
  KernelMurderSession,
  MurderCompareAndSwapResult,
  MurderLedgerSnapshot,
  MurderStore,
  SignedMurderReceipt,
  StoredMurderSession,
} from "./store";

const PRODUCTION_KERNEL_SHA256 =
  "3d1aa89a83e782a66bd03f838636d952de079386b22de198d270075c0839d36f";

export type MurderAuthorityErrorCode =
  | "SESSION_EXISTS"
  | "SESSION_MISSING"
  | "RUN_MISMATCH"
  | "SKIPPED_ROOM"
  | "DUPLICATE_ATTEMPT"
  | "STALE_CHAIN_HEAD"
  | "REPLAYED_NONCE"
  | "INVALID_STATE"
  | "KERNEL_REJECTED";

export class MurderAuthorityError extends Error {
  constructor(
    readonly code: MurderAuthorityErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MurderAuthorityError";
  }
}

interface KernelAttemptReceipt {
  readonly room: number;
  readonly attempt: number;
  readonly outcome: "ADMITTED" | "SCAR" | "LOCKJAW";
  readonly strikes: number;
  readonly tumbler_labels: number[];
  readonly output_sha256: string;
  readonly verified_event_ids: string[];
  readonly prior_chain_head: string;
  readonly chain_head: string;
  readonly scramble_commitment_sha256: string | null;
}

interface KernelRecoveryReceipt {
  readonly room: number;
  readonly strikes_preserved: number;
  readonly prior_chain_head: string;
  readonly chain_head: string;
}

interface KernelConductorReceipt {
  readonly verdict: "SILENCE" | "DISCORD" | "HARMONY";
  readonly prior_chain_head: string;
  readonly chain_head: string;
}

interface KernelTransition<T> {
  readonly session: KernelMurderSession;
  readonly receipt: T;
}

export interface MurderAttemptDecision {
  readonly accepted: boolean;
  readonly forgeReplayChecksum: string;
  readonly forgeEventChainHead: string;
}

export interface MurderRecoveryRequest {
  readonly sessionId: string;
  readonly runId: string;
  readonly priorChainHead: string;
  readonly pattern: readonly ["C", "E", "G"];
}

export interface MurderConductorRequest {
  readonly sessionId: string;
  readonly runId: string;
  readonly priorChainHead: string;
  readonly gate33Output: string;
  readonly inputSha256: string;
  readonly proofLayersValid: boolean;
  readonly mirrorDossierValid: boolean;
  readonly giftManifestValid: boolean;
  readonly roomReceiptIds: readonly string[];
  readonly tumblerTranscriptSha256: string;
  readonly forgeBundleSha256: string;
  readonly mirrorDossierSha256: string;
  readonly proofLayerSha256: readonly string[];
  readonly giftManifestSha256: string;
  readonly forgeReplayChecksum: string;
  readonly forgeEventChainHead: string;
}

export interface MurderRenderRequest {
  readonly sessionId: string;
  readonly runId: string;
  readonly authorityReceiptId: string;
  readonly sourceEvent: { readonly event_id: string; readonly event_type: string };
  readonly cueState: MurderCueState;
  readonly cueId: string;
  readonly audioAssets: readonly { readonly asset_id: string; readonly sha256: string }[];
  readonly videoAssets: readonly { readonly asset_id: string; readonly sha256: string }[];
}

function digest(value: unknown): string {
  return createHash("sha256").update(canonicalReceiptBytes(value)).digest("hex");
}

function roomReceipts(receipts: readonly SignedMurderReceipt[]): MurderRoomReceipt[] {
  return receipts.filter((receipt): receipt is MurderRoomReceipt => "attempt" in receipt);
}

function toPublicSession(
  kernelSession: KernelMurderSession,
  receipts: readonly SignedMurderReceipt[],
  createdAt: string,
  updatedAt: string,
): MurderSession {
  return MurderSessionSchema.parse({
    schema: "murder.session/v1",
    session_id: kernelSession.session_id,
    run_id: kernelSession.run_id,
    state: kernelSession.state,
    active_room: kernelSession.active_room,
    strikes: kernelSession.strikes,
    chain_head: kernelSession.chain_head,
    admitted_receipt_ids: roomReceipts(receipts)
      .filter((receipt) => receipt.outcome === "ADMITTED")
      .map((receipt) => receipt.receipt_id),
    created_at: createdAt,
    updated_at: updatedAt,
  });
}

function requireRecord(
  record: StoredMurderSession | null,
  sessionId: string,
  runId: string,
): StoredMurderSession {
  if (!record) throw new MurderAuthorityError("SESSION_MISSING", "Murder session does not exist");
  if (record.kernelSession.session_id !== sessionId) {
    throw new MurderAuthorityError("SESSION_MISSING", "Murder session identity mismatch");
  }
  if (record.kernelSession.run_id !== runId) {
    throw new MurderAuthorityError("RUN_MISMATCH", "Murder session belongs to another Forge run");
  }
  return record;
}

function requireCurrentHead(record: StoredMurderSession, priorChainHead: string): void {
  if (record.kernelSession.chain_head !== priorChainHead) {
    throw new MurderAuthorityError("STALE_CHAIN_HEAD", "Murder transition has a stale chain head");
  }
}

function mapCasResult(result: MurderCompareAndSwapResult): never {
  switch (result) {
    case "SESSION_MISSING":
      throw new MurderAuthorityError("SESSION_MISSING", "Murder session disappeared before commit");
    case "STALE_CHAIN_HEAD":
      throw new MurderAuthorityError("STALE_CHAIN_HEAD", "Murder transition lost compare-and-swap");
    case "REPLAYED_NONCE":
      throw new MurderAuthorityError("REPLAYED_NONCE", "Murder attempt nonce was already consumed");
    case "COMMITTED":
      throw new Error("committed CAS must not be mapped as an error");
  }
}

export class MurderAuthority {
  constructor(private readonly options: {
    readonly store: MurderStore;
    readonly kernel: MurderKernel;
    readonly signer: MurderReceiptSigner;
    readonly scrambleSecretHex: string;
    readonly kernelSha256: string;
    readonly now?: () => Date;
  }) {
    if (!/^[0-9a-f]{64}$/.test(options.scrambleSecretHex)) {
      throw new TypeError("Murder scramble secret must be exactly 32 bytes of lowercase hex");
    }
    if (!/^[0-9a-f]{64}$/.test(options.kernelSha256)) {
      throw new TypeError("Murder kernel SHA-256 must be lowercase hex");
    }
  }

  private issuedAt(): string {
    return (this.options.now?.() ?? new Date()).toISOString();
  }

  verificationKey() {
    return this.options.signer.verificationKey;
  }

  transformAll(sentence: string): readonly string[] {
    const result = this.options.kernel.call<string[]>("transform_all", { sentence });
    if (!result.ok) {
      throw new MurderAuthorityError("KERNEL_REJECTED", result.error);
    }
    return result.value;
  }

  async commission(input: {
    readonly sessionId: string;
    readonly runId: string;
    readonly initialChainHead: string;
  }): Promise<MurderSession> {
    const timestamp = this.issuedAt();
    const kernelSession: KernelMurderSession = {
      session_id: input.sessionId,
      run_id: input.runId,
      state: "ROOM_ACTIVE",
      active_room: 1,
      strikes: [0, 0, 0, 0, 0, 0, 0],
      chain_head: input.initialChainHead,
      admitted_rooms: [],
      history: [],
    };
    const publicSession = toPublicSession(kernelSession, [], timestamp, timestamp);
    const result = await this.options.store.create({
      kernelSession,
      publicSession,
      receipts: [],
      sensoryReceipts: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    if (result === "SESSION_EXISTS") {
      return requireRecord(
        await this.options.store.read(input.sessionId),
        input.sessionId,
        input.runId,
      ).publicSession;
    }
    return publicSession;
  }

  async snapshot(input: {
    readonly sessionId: string;
    readonly runId: string;
  }): Promise<MurderLedgerSnapshot> {
    const record = requireRecord(
      await this.options.store.read(input.sessionId),
      input.sessionId,
      input.runId,
    );
    return {
      session: record.publicSession,
      receipts: record.receipts,
      sensoryReceipts: record.sensoryReceipts,
    };
  }

  async consumeRateLimit(input: {
    readonly keyDigest: string;
    readonly windowStartEpochSeconds: number;
    readonly limit: number;
  }) {
    return this.options.store.consumeRateLimit(input);
  }

  async attempt(
    rawAttempt: MurderAttempt,
    decision: MurderAttemptDecision,
  ): Promise<{ readonly session: MurderSession; readonly receipt: MurderRoomReceipt }> {
    const attempt = MurderAttemptSchema.parse(rawAttempt);
    const record = requireRecord(
      await this.options.store.read(attempt.session_id),
      attempt.session_id,
      attempt.run_id,
    );
    if (record.kernelSession.active_room !== attempt.room) {
      throw new MurderAuthorityError("SKIPPED_ROOM", "only the active Murder room may be attempted");
    }
    requireCurrentHead(record, attempt.prior_chain_head);
    const expectedAttempt = roomReceipts(record.receipts)
      .filter((receipt) => receipt.room === attempt.room).length + 1;
    if (attempt.attempt !== expectedAttempt) {
      throw new MurderAuthorityError(
        "DUPLICATE_ATTEMPT",
        `Murder room ${attempt.room} requires attempt ${expectedAttempt}`,
      );
    }
    const admittedSeed = roomReceipts(record.receipts)
      .find((receipt) => receipt.room === 1 && receipt.outcome === "ADMITTED")
      ?.input_sha256;
    if (admittedSeed && attempt.input_sha256 !== admittedSeed) {
      throw new MurderAuthorityError(
        "INVALID_STATE",
        "the Room One seed sentence is immutable after admission",
      );
    }

    const outputSha256 = digest({
      input_sha256: attempt.input_sha256,
      claimed_outputs_sha256: attempt.claimed_outputs_sha256,
    });
    const kernelResult = this.options.kernel.call<KernelTransition<KernelAttemptReceipt>>(
      "apply_attempt",
      {
        session: record.kernelSession,
        attempt: {
          room: attempt.room,
          attempt: attempt.attempt,
          nonce: attempt.nonce,
          prior_chain_head: attempt.prior_chain_head,
          accepted: decision.accepted,
          output_sha256: outputSha256,
          verified_event_ids: attempt.verified_event_ids,
        },
        scramble_secret_hex: this.options.scrambleSecretHex,
      },
    );
    if (!kernelResult.ok) {
      throw new MurderAuthorityError("KERNEL_REJECTED", kernelResult.error);
    }

    const timestamp = this.issuedAt();
    const kernelReceipt = kernelResult.value.receipt;
    const receipt = MurderRoomReceiptSchema.parse(this.options.signer.sign({
      schema: "murder.receipt/v1",
      session_id: attempt.session_id,
      run_id: attempt.run_id,
      prior_chain_head: kernelReceipt.prior_chain_head,
      chain_head: kernelReceipt.chain_head,
      kernel_sha256: this.options.kernelSha256,
      rules_sha256: MURDER_RULES_SHA256,
      issued_at: timestamp,
      room: kernelReceipt.room,
      attempt: kernelReceipt.attempt,
      outcome: kernelReceipt.outcome,
      strikes: kernelReceipt.strikes,
      tumbler_labels: kernelReceipt.tumbler_labels,
      input_sha256: attempt.input_sha256,
      output_sha256: kernelReceipt.output_sha256,
      verified_event_ids: kernelReceipt.verified_event_ids,
      forge_replay_checksum: decision.forgeReplayChecksum,
      forge_event_chain_head: decision.forgeEventChainHead,
      next_room: kernelReceipt.outcome === "ADMITTED"
        ? kernelResult.value.session.active_room
        : null,
      scramble_commitment_sha256: kernelReceipt.scramble_commitment_sha256,
    }));
    const receipts = [...record.receipts, receipt];
    const next: StoredMurderSession = {
      kernelSession: kernelResult.value.session,
      publicSession: toPublicSession(
        kernelResult.value.session,
        receipts,
        record.createdAt,
        timestamp,
      ),
      receipts,
      sensoryReceipts: record.sensoryReceipts,
      createdAt: record.createdAt,
      updatedAt: timestamp,
    };
    const result = await this.options.store.compareAndSwap({
      sessionId: attempt.session_id,
      expectedChainHead: attempt.prior_chain_head,
      nonceDigest: digest({ session_id: attempt.session_id, nonce: attempt.nonce }),
      next,
      receipt,
    });
    if (result !== "COMMITTED") mapCasResult(result);
    return { session: next.publicSession, receipt };
  }

  async recover(
    request: MurderRecoveryRequest,
  ): Promise<{ readonly session: MurderSession; readonly receipt: MurderRecoveryReceipt }> {
    const record = requireRecord(
      await this.options.store.read(request.sessionId),
      request.sessionId,
      request.runId,
    );
    requireCurrentHead(record, request.priorChainHead);
    if (record.kernelSession.state !== "LOCKJAW") {
      throw new MurderAuthorityError("INVALID_STATE", "Murder recovery requires LOCKJAW");
    }
    const kernelResult = this.options.kernel.call<KernelTransition<KernelRecoveryReceipt>>(
      "recover",
      {
        session: record.kernelSession,
        prior_chain_head: request.priorChainHead,
        pattern: request.pattern,
      },
    );
    if (!kernelResult.ok) {
      throw new MurderAuthorityError("KERNEL_REJECTED", kernelResult.error);
    }
    const timestamp = this.issuedAt();
    const kernelReceipt = kernelResult.value.receipt;
    const receipt = MurderRecoveryReceiptSchema.parse(this.options.signer.sign({
      schema: "murder.receipt/v1",
      session_id: request.sessionId,
      run_id: request.runId,
      prior_chain_head: kernelReceipt.prior_chain_head,
      chain_head: kernelReceipt.chain_head,
      kernel_sha256: this.options.kernelSha256,
      rules_sha256: MURDER_RULES_SHA256,
      issued_at: timestamp,
      room: kernelReceipt.room,
      recovery_pattern: request.pattern,
      strikes_preserved: kernelReceipt.strikes_preserved,
      outcome: "ROOM_ACTIVE",
    }));
    const receipts = [...record.receipts, receipt];
    const next: StoredMurderSession = {
      kernelSession: kernelResult.value.session,
      publicSession: toPublicSession(
        kernelResult.value.session,
        receipts,
        record.createdAt,
        timestamp,
      ),
      receipts,
      sensoryReceipts: record.sensoryReceipts,
      createdAt: record.createdAt,
      updatedAt: timestamp,
    };
    const result = await this.options.store.compareAndSwap({
      sessionId: request.sessionId,
      expectedChainHead: request.priorChainHead,
      nonceDigest: null,
      next,
      receipt,
    });
    if (result !== "COMMITTED") mapCasResult(result);
    return { session: next.publicSession, receipt };
  }

  async conduct(
    request: MurderConductorRequest,
  ): Promise<{ readonly session: MurderSession; readonly receipt: ConductorReceipt }> {
    const record = requireRecord(
      await this.options.store.read(request.sessionId),
      request.sessionId,
      request.runId,
    );
    requireCurrentHead(record, request.priorChainHead);
    const admittedPriorRooms = roomReceipts(record.receipts)
      .filter((receipt) => receipt.outcome === "ADMITTED");
    const priorRoomsValid = admittedPriorRooms.length === 6
      && admittedPriorRooms.every((receipt, index) => (
        receipt.room === index + 1
        && receipt.receipt_id === request.roomReceiptIds[index]
        && receipt.input_sha256 === request.inputSha256
      ));
    const kernelResult = this.options.kernel.call<KernelTransition<KernelConductorReceipt>>(
      "conduct",
      {
        session: record.kernelSession,
        input: {
          prior_chain_head: request.priorChainHead,
          gate_33_output: request.gate33Output,
          prior_rooms_valid: priorRoomsValid,
          proof_layers_valid: request.proofLayersValid,
          mirror_dossier_valid: request.mirrorDossierValid,
          gift_manifest_valid: request.giftManifestValid,
        },
      },
    );
    if (!kernelResult.ok) {
      throw new MurderAuthorityError("KERNEL_REJECTED", kernelResult.error);
    }
    const timestamp = this.issuedAt();
    const kernelReceipt = kernelResult.value.receipt;
    const receipt = ConductorReceiptSchema.parse(this.options.signer.sign({
      schema: "murder.receipt/v1",
      session_id: request.sessionId,
      run_id: request.runId,
      prior_chain_head: kernelReceipt.prior_chain_head,
      chain_head: kernelReceipt.chain_head,
      kernel_sha256: this.options.kernelSha256,
      rules_sha256: MURDER_RULES_SHA256,
      issued_at: timestamp,
      verdict: kernelReceipt.verdict,
      room_receipt_ids: request.roomReceiptIds,
      tumbler_transcript_sha256: request.tumblerTranscriptSha256,
      forge_bundle_sha256: request.forgeBundleSha256,
      mirror_dossier_sha256: request.mirrorDossierSha256,
      proof_layer_sha256: request.proofLayerSha256,
      gift_manifest_sha256: request.giftManifestSha256,
      forge_replay_checksum: request.forgeReplayChecksum,
      forge_event_chain_head: request.forgeEventChainHead,
    }));
    const receipts = [...record.receipts, receipt];
    const next: StoredMurderSession = {
      kernelSession: kernelResult.value.session,
      publicSession: toPublicSession(
        kernelResult.value.session,
        receipts,
        record.createdAt,
        timestamp,
      ),
      receipts,
      sensoryReceipts: record.sensoryReceipts,
      createdAt: record.createdAt,
      updatedAt: timestamp,
    };
    const result = await this.options.store.compareAndSwap({
      sessionId: request.sessionId,
      expectedChainHead: request.priorChainHead,
      nonceDigest: null,
      next,
      receipt,
    });
    if (result !== "COMMITTED") mapCasResult(result);
    return { session: next.publicSession, receipt };
  }

  async render(request: MurderRenderRequest): Promise<{
    readonly plan: Awaited<ReturnType<typeof resolveMurderCue>>;
    readonly receipt: SensoryRenderReceipt;
  }> {
    const record = requireRecord(
      await this.options.store.read(request.sessionId),
      request.sessionId,
      request.runId,
    );
    const authorityReceipt = record.receipts.find(
      (receipt) => receipt.receipt_id === request.authorityReceiptId,
    );
    if (!authorityReceipt) {
      throw new MurderAuthorityError("INVALID_STATE", "sensory render requires a stored authority receipt");
    }
    const plan = await resolveMurderCue({
      receipt: authorityReceipt,
      source_event: request.sourceEvent,
      cue_state: request.cueState,
      cue_id: request.cueId,
      audio_assets: request.audioAssets,
      video_assets: request.videoAssets,
    }, this.options.signer.verificationKey);
    const existing = record.sensoryReceipts.find((receipt) => (
      receipt.authority_receipt_id === authorityReceipt.receipt_id
      && receipt.asset_manifest_sha256 === plan.asset_manifest_sha256
    ));
    if (existing) return { plan, receipt: existing };
    const receipt = createSensoryRenderReceipt({
      authorityReceipt,
      plan,
      signer: this.options.signer,
      renderedAt: this.issuedAt(),
    });
    const result = await this.options.store.appendSensoryReceipt({
      sessionId: request.sessionId,
      receipt,
    });
    if (result === "APPENDED") return { plan, receipt };
    if (result === "ALREADY_EXISTS") {
      const reread = requireRecord(
        await this.options.store.read(request.sessionId),
        request.sessionId,
        request.runId,
      );
      const raced = reread.sensoryReceipts.find((candidate) => (
        candidate.authority_receipt_id === authorityReceipt.receipt_id
        && candidate.asset_manifest_sha256 === plan.asset_manifest_sha256
      ));
      if (raced) return { plan, receipt: raced };
    }
    throw new MurderAuthorityError("INVALID_STATE", `sensory render append failed: ${result}`);
  }
}

function requireEnvironment(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is required for the production Murder authority`);
  return value;
}

export function assertDurableMurderStore(store: Readonly<{ durability: string }>): void {
  if (store.durability !== "durable") {
    throw new Error("production Murder authority refuses non-durable storage");
  }
}

export async function createProductionAuthority(options: {
  readonly env?: NodeJS.ProcessEnv;
  readonly now?: () => Date;
} = {}): Promise<MurderAuthority> {
  const env = options.env ?? process.env;
  const databaseUrl = requireEnvironment(env, "DATABASE_URL");
  const privateKeyBase64 = requireEnvironment(env, "MURDER_SIGNING_PRIVATE_KEY_PEM_BASE64");
  const keyId = requireEnvironment(env, "MURDER_SIGNING_KEY_ID");
  const scrambleSecretHex = requireEnvironment(env, "MURDER_SCRAMBLE_SECRET_HEX");
  const kernelPath = env.MURDER_KERNEL_PATH
    ? resolve(env.MURDER_KERNEL_PATH)
    : resolve(process.cwd(), "public/murder/murder_kernel.wasm");
  const wasm = await readFile(kernelPath);
  const actualKernelSha256 = createHash("sha256").update(wasm).digest("hex");
  if (actualKernelSha256 !== PRODUCTION_KERNEL_SHA256) {
    throw new Error("production Murder kernel does not match its pinned SHA-256");
  }
  const store = NeonMurderStore.fromConnectionString(databaseUrl);
  assertDurableMurderStore(store);
  await store.migrate();
  return new MurderAuthority({
    store,
    kernel: await instantiateMurderKernel(wasm),
    signer: createEd25519Signer({
      keyId,
      privateKey: Buffer.from(privateKeyBase64, "base64"),
    }),
    scrambleSecretHex,
    kernelSha256: actualKernelSha256,
    now: options.now,
  });
}
