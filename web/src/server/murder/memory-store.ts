import type {
  MurderCompareAndSwap,
  MurderCompareAndSwapResult,
  MurderCreateResult,
  MurderRateLimitRequest,
  MurderRateLimitResult,
  MurderSensoryAppendResult,
  MurderStore,
  StoredMurderSession,
} from "./store";
import { assertMurderAppendInvariants } from "./store";

interface MemoryRecord {
  record: StoredMurderSession;
  nonceDigests: Set<string>;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class MemoryMurderStore implements MurderStore {
  readonly durability = "memory" as const;
  readonly #records = new Map<string, MemoryRecord>();
  readonly #rateLimits = new Map<string, number>();

  async create(record: StoredMurderSession): Promise<MurderCreateResult> {
    const sessionId = record.kernelSession.session_id;
    if (this.#records.has(sessionId)) return "SESSION_EXISTS";
    this.#records.set(sessionId, {
      record: clone(record),
      nonceDigests: new Set(),
    });
    return "CREATED";
  }

  async read(sessionId: string): Promise<StoredMurderSession | null> {
    const stored = this.#records.get(sessionId);
    return stored ? clone(stored.record) : null;
  }

  async compareAndSwap(
    command: MurderCompareAndSwap,
  ): Promise<MurderCompareAndSwapResult> {
    assertMurderAppendInvariants(command);
    const stored = this.#records.get(command.sessionId);
    if (!stored) return "SESSION_MISSING";
    if (stored.record.kernelSession.chain_head !== command.expectedChainHead) {
      return "STALE_CHAIN_HEAD";
    }
    if (command.nonceDigest && stored.nonceDigests.has(command.nonceDigest)) {
      return "REPLAYED_NONCE";
    }
    if (command.nonceDigest) stored.nonceDigests.add(command.nonceDigest);
    stored.record = clone(command.next);
    return "COMMITTED";
  }

  async appendSensoryReceipt(input: Readonly<{
    sessionId: string;
    receipt: import("../../lib/murder/contracts").SensoryRenderReceipt;
  }>): Promise<MurderSensoryAppendResult> {
    const stored = this.#records.get(input.sessionId);
    if (!stored) return "SESSION_MISSING";
    if (!stored.record.receipts.some((receipt) => receipt.receipt_id === input.receipt.authority_receipt_id)) {
      return "AUTHORITY_RECEIPT_MISSING";
    }
    if (stored.record.sensoryReceipts.some((receipt) => (
      receipt.authority_receipt_id === input.receipt.authority_receipt_id
      && receipt.asset_manifest_sha256 === input.receipt.asset_manifest_sha256
    ))) return "ALREADY_EXISTS";
    stored.record = clone({
      ...stored.record,
      sensoryReceipts: [...stored.record.sensoryReceipts, input.receipt],
    });
    return "APPENDED";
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
    const key = `${request.keyDigest}:${request.windowStartEpochSeconds}`;
    const next = (this.#rateLimits.get(key) ?? 0) + 1;
    if (next > request.limit) return "LIMITED";
    this.#rateLimits.set(key, next);
    return "ALLOWED";
  }
}
