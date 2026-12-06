import type {
  ConductorReceipt,
  MurderRecoveryReceipt,
  MurderRoomReceipt,
  MurderSession,
  SensoryRenderReceipt,
} from "../../lib/murder/contracts";

export type SignedMurderReceipt =
  | MurderRoomReceipt
  | MurderRecoveryReceipt
  | ConductorReceipt;

export type KernelSessionState =
  | "ROOM_ACTIVE"
  | "LOCKJAW"
  | "CONDUCTING"
  | "SEALED"
  | "ABORTED";

export interface KernelMurderSession {
  readonly session_id: string;
  readonly run_id: string;
  readonly state: KernelSessionState;
  readonly active_room: number | null;
  readonly strikes: [number, number, number, number, number, number, number];
  readonly chain_head: string;
  readonly admitted_rooms: readonly number[];
  readonly history: readonly unknown[];
}

export interface StoredMurderSession {
  readonly kernelSession: KernelMurderSession;
  readonly publicSession: MurderSession;
  readonly receipts: readonly SignedMurderReceipt[];
  readonly sensoryReceipts: readonly SensoryRenderReceipt[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface MurderLedgerSnapshot {
  readonly session: MurderSession;
  readonly receipts: readonly SignedMurderReceipt[];
  readonly sensoryReceipts: readonly SensoryRenderReceipt[];
}

export interface MurderCompareAndSwap {
  readonly sessionId: string;
  readonly expectedChainHead: string;
  readonly nonceDigest: string | null;
  readonly next: StoredMurderSession;
  readonly receipt: SignedMurderReceipt;
}

export type MurderCreateResult = "CREATED" | "SESSION_EXISTS";
export type MurderCompareAndSwapResult =
  | "COMMITTED"
  | "SESSION_MISSING"
  | "STALE_CHAIN_HEAD"
  | "REPLAYED_NONCE";
export type MurderRateLimitResult = "ALLOWED" | "LIMITED";
export type MurderSensoryAppendResult = "APPENDED" | "ALREADY_EXISTS" | "SESSION_MISSING" | "AUTHORITY_RECEIPT_MISSING";

export interface MurderRateLimitRequest {
  readonly keyDigest: string;
  readonly windowStartEpochSeconds: number;
  readonly limit: number;
}

export interface MurderStore {
  readonly durability: "memory" | "durable";
  create(record: StoredMurderSession): Promise<MurderCreateResult>;
  read(sessionId: string): Promise<StoredMurderSession | null>;
  compareAndSwap(command: MurderCompareAndSwap): Promise<MurderCompareAndSwapResult>;
  appendSensoryReceipt(input: Readonly<{
    sessionId: string;
    receipt: SensoryRenderReceipt;
  }>): Promise<MurderSensoryAppendResult>;
  consumeRateLimit(request: MurderRateLimitRequest): Promise<MurderRateLimitResult>;
}

export function assertMurderAppendInvariants(command: MurderCompareAndSwap): void {
  if (command.receipt.prior_chain_head !== command.expectedChainHead
    || command.next.kernelSession.chain_head !== command.receipt.chain_head
    || command.next.publicSession.chain_head !== command.receipt.chain_head
    || command.next.kernelSession.session_id !== command.sessionId
    || command.next.publicSession.session_id !== command.sessionId
    || command.receipt.session_id !== command.sessionId
    || command.next.kernelSession.run_id !== command.receipt.run_id
    || command.next.publicSession.run_id !== command.receipt.run_id
    || command.next.receipts.at(-1)?.receipt_id !== command.receipt.receipt_id) {
    throw new TypeError("Murder compare-and-swap command violates append invariants");
  }
}
