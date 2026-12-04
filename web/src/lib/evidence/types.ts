import type { DomainEventV1, ReplayStateV1 } from "../schemas/forge";

export interface ReceiptRecord {
  readonly entry_hash: string;
  readonly prev_hash: string;
  readonly seq: number;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface ClaimRecord {
  readonly claim_id: string;
  readonly effect: string;
  readonly status: string;
  readonly limitations: string;
  readonly event_ids: readonly string[];
  readonly supporting_receipts: readonly string[];
  readonly analysis_source: Readonly<{
    path: string;
    start_line: number;
    end_line: number;
    file_sha256: string;
  }>;
}

export interface TracePulse {
  readonly caused_by: string | null;
  readonly event_id: string | null;
  readonly file_sha256: string | null;
  readonly heldout_commitment_sha256: string | null;
  readonly line: number | null;
  readonly path: string | null;
  readonly phase: string | null;
  readonly prev_hash: string;
  readonly run_id: string;
  readonly schema: string;
  readonly seq: number;
  readonly trace_hash: string;
}

export interface EvidenceCorpus {
  readonly receipts: readonly ReceiptRecord[];
  readonly report: Readonly<Record<string, unknown>>;
  readonly claims: Readonly<{
    run_id: string;
    schema: string;
    claims: readonly ClaimRecord[];
  }>;
  readonly replayState: ReplayStateV1 | null;
  readonly sourceInventory: Readonly<Record<string, unknown>>;
  readonly sourceFiles: Readonly<Record<string, string>>;
  readonly heldoutCommitments: Readonly<Record<string, unknown>>;
  readonly heldoutDisclosure: Readonly<Record<string, unknown>>;
  readonly traceBatch: readonly TracePulse[];
}

export interface BundleVerificationRecord {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly run_id: string | null;
  readonly canonical_payload_sha256: string | null;
  readonly replay_checksum: string | null;
}

export interface SealedEvidenceEnvelope {
  readonly corpus: EvidenceCorpus;
  readonly verification: BundleVerificationRecord;
  readonly canonicalPayload: Readonly<{
    schema: string;
    payload: Readonly<Record<string, unknown>>;
    payload_sha256: string;
  }>;
  readonly canonicalPayloadText: string;
  readonly cueMap: unknown;
  readonly cueMapText: string;
  readonly claimsArtifact: unknown;
  readonly claimsArtifactText: string;
  readonly replayStateText: string;
  readonly eventsText: string;
  readonly receiptsText: string;
  readonly sourceInventoryArtifact: Readonly<Record<string, unknown>>;
  readonly sourceInventoryText: string;
}

export interface CounterfactualRequest {
  readonly seed: number;
  readonly narrative_focus: "fixed" | "random" | "lineage";
}

export type CounterfactualLauncher = (request: CounterfactualRequest) => Promise<string>;

export function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : {};
}

export function asRecords(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

export function eventPayload(event: DomainEventV1): Readonly<Record<string, unknown>> {
  return event.payload as Readonly<Record<string, unknown>>;
}

export function textValue(value: unknown, fallback = "UNKNOWN"): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}
