import type {
  HelixIdentityCatalog,
  HelixIdentityCatalogPage,
  HelixIdentityCatalogRequest,
  HelixIdentityStore,
  HelixRegisterCommand,
  HelixRegisterResult,
  HelixRecoveryCommand,
  HelixRecoveryResult,
  HelixTransitionCommand,
  HelixTransitionResult,
  StoredHelixObject,
} from "./identity-store";
import { HelixDigestSchema } from "./contracts";
import {
  createRegisteredObject,
  registrationMatches,
  validateTransitionCommand,
  validateRecoveryCommand,
} from "./identity-store";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
  }
  return value;
}

function snapshot(record: StoredHelixObject): StoredHelixObject {
  return deepFreeze(structuredClone(record));
}

export class MemoryHelixIdentityStore implements HelixIdentityStore, HelixIdentityCatalog {
  readonly durability = "memory" as const;

  private readonly records = new Map<string, StoredHelixObject>();

  async register(command: HelixRegisterCommand): Promise<HelixRegisterResult> {
    const candidate = createRegisteredObject(command);
    const existing = this.records.get(candidate.identity.object_sha256);
    if (existing) {
      return registrationMatches(existing, command)
        ? { status: "EXISTING", record: snapshot(existing) }
        : { status: "CONFLICT", record: null };
    }
    const stored = snapshot(candidate);
    this.records.set(stored.identity.object_sha256, stored);
    return { status: "CREATED", record: snapshot(stored) };
  }

  async read(objectSha256: string): Promise<StoredHelixObject | null> {
    const record = this.records.get(objectSha256);
    return record ? snapshot(record) : null;
  }

  async listPage(request: HelixIdentityCatalogRequest): Promise<HelixIdentityCatalogPage> {
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) {
      throw new TypeError("Helix authority page limit must be between 1 and 100");
    }
    const after = request.afterObjectSha256 === null
      ? null
      : HelixDigestSchema.parse(request.afterObjectSha256);
    const digests = [...this.records.keys()]
      .sort()
      .filter((digest) => after === null || digest > after);
    const selected = digests.slice(0, request.limit);
    return {
      records: selected.map((digest) => snapshot(this.records.get(digest)!)),
      nextCursor: digests.length > selected.length ? selected.at(-1) ?? null : null,
    };
  }

  async compareAndSwap(command: HelixTransitionCommand): Promise<HelixTransitionResult> {
    const current = this.records.get(command.objectSha256);
    if (!current) return "OBJECT_MISSING";
    if (current.identity.chain_head !== command.expectedChainHead) {
      return "STALE_CHAIN_HEAD";
    }
    if ([...current.transitions, ...current.recoveries]
      .some((receipt) => receipt.receipt_id === command.transition.receipt_id)) {
      return "DUPLICATE_RECEIPT";
    }
    const invalid = validateTransitionCommand(current, command);
    if (invalid) return invalid;
    const next = snapshot({
      identity: command.nextIdentity,
      hot: command.transition.hot,
      cold: command.transition.cold,
      transitions: [...current.transitions, command.transition],
      recoveries: current.recoveries,
    });
    this.records.set(command.objectSha256, next);
    return "COMMITTED";
  }

  async appendRecovery(command: HelixRecoveryCommand): Promise<HelixRecoveryResult> {
    const current = this.records.get(command.objectSha256);
    if (!current) return "OBJECT_MISSING";
    if (current.identity.chain_head !== command.expectedChainHead) {
      return "STALE_CHAIN_HEAD";
    }
    if ([...current.transitions, ...current.recoveries]
      .some((receipt) => receipt.receipt_id === command.recovery.receipt_id)) {
      return "DUPLICATE_RECEIPT";
    }
    const invalid = validateRecoveryCommand(current, command);
    if (invalid) return invalid;
    const next = snapshot({
      identity: command.nextIdentity,
      hot: command.recovery.restored_location,
      cold: command.recovery.source_location,
      transitions: current.transitions,
      recoveries: [...current.recoveries, command.recovery],
    });
    this.records.set(command.objectSha256, next);
    return "COMMITTED";
  }
}
