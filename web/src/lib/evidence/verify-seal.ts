import {
  CueMapV1Schema,
  ReplayStateV1Schema,
  RunBundleV1Schema,
  type RunBundleV1,
} from "../schemas/forge";
import type { VerifiedRunState } from "../run-store/reducer";
import { canonicalJson, sha256Hex } from "../run-store/verify-event";
import { asRecord, asRecords, type SealedEvidenceEnvelope } from "./types";

export interface EvidenceSealResult {
  readonly valid: boolean;
  readonly bundle: unknown;
  readonly reason: string | null;
  readonly semanticSealEventId: string | null;
  readonly semanticSealEventHash: string | null;
}

const encoder = new TextEncoder();
const GENESIS = "0".repeat(64);

function fail(bundle: unknown, reason: string): EvidenceSealResult {
  return {
    valid: false,
    bundle,
    reason,
    semanticSealEventId: null,
    semanticSealEventHash: null,
  };
}

function equal(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

async function verifyFile(
  bundle: RunBundleV1,
  path: string,
  raw: string | Uint8Array,
): Promise<string | null> {
  const bytes = typeof raw === "string" ? encoder.encode(raw) : raw;
  const entry = bundle.files.find((candidate) => candidate.path === path);
  if (!entry) return `${path} is absent from the bundle inventory`;
  if (entry.size_bytes !== bytes.byteLength) return `${path} size does not match the bundle inventory`;
  if (entry.sha256 !== await sha256Hex(bytes)) return `${path} digest does not match the bundle inventory`;
  return null;
}

export async function verifyEvidenceSeal(
  state: VerifiedRunState,
  rawBundle: unknown,
  envelope: SealedEvidenceEnvelope,
): Promise<EvidenceSealResult> {
  try {
    const parsedBundle = RunBundleV1Schema.safeParse(rawBundle);
    if (!parsedBundle.success) return fail(rawBundle, "bundle failed the Phase A schema");
    const bundle = parsedBundle.data;
    const parsedReplay = ReplayStateV1Schema.safeParse(envelope.corpus.replayState);
    if (!parsedReplay.success) return fail(bundle, "replay failed the Phase A contract");
    const replay = parsedReplay.data;
    const parsedCue = CueMapV1Schema.safeParse(envelope.cueMap);
    if (!parsedCue.success) return fail(bundle, "cue map failed the Phase A schema");
    const cueMap = parsedCue.data;
    if (replay.checksum !== bundle.replay_checksum) {
      return fail(bundle, "replay checksum does not match the received bundle");
    }
    const verification = envelope.verification;
    if (!verification.valid || verification.errors.length
      || verification.run_id !== bundle.run_id
      || verification.canonical_payload_sha256 !== bundle.canonical_payload_sha256
      || verification.replay_checksum !== bundle.replay_checksum) {
      return fail(bundle, "Python bundle verification result does not bind the received seal");
    }
    if (bundle.run_id !== state.runId || bundle.event_chain_head !== state.headHash) {
      return fail(bundle, "bundle does not close the verified browser event chain");
    }
    const canonical = envelope.canonicalPayload;
    if (canonical.schema !== "ancestral_program_forge_canonical_payload/v1") {
      return fail(bundle, "canonical payload schema is not Phase A V1");
    }
    if (canonical.payload_sha256 !== bundle.canonical_payload_sha256) {
      return fail(bundle, "canonical payload digest does not close");
    }
    if (!equal(JSON.parse(envelope.canonicalPayloadText), canonical)) {
      return fail(bundle, "canonical payload body differs from its displayed evidence object");
    }
    if (!equal(JSON.parse(envelope.cueMapText), cueMap)
      || !equal(JSON.parse(envelope.claimsArtifactText), envelope.claimsArtifact)
      || !equal(JSON.parse(envelope.replayStateText), replay)
      || !equal(JSON.parse(envelope.sourceInventoryText), envelope.sourceInventoryArtifact)) {
      return fail(bundle, "artifact bodies differ from their displayed evidence objects");
    }
    for (const [path, raw] of [
      ["canonical-payload.json", envelope.canonicalPayloadText],
      ["cue-map.json", envelope.cueMapText],
      ["claims.json", envelope.claimsArtifactText],
      ["replay-state.json", envelope.replayStateText],
      ["v1/receipts.jsonl", envelope.receiptsText],
      ["observation/source-inventory.json", envelope.sourceInventoryText],
      ["observation/events.jsonl", envelope.eventsText],
    ] as const) {
      const reason = await verifyFile(bundle, path, raw);
      if (reason) return fail(bundle, reason);
    }
    if (cueMap.cue_map_version !== state.cueMapVersion
      || !equal(canonical.payload.cue_map, cueMap)) {
      return fail(bundle, "cue map does not close the canonical payload");
    }
    const receipts = envelope.receiptsText.trimEnd().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    if (!equal(receipts, envelope.corpus.receipts)
      || !equal(canonical.payload.receipts, envelope.corpus.receipts)) {
      return fail(bundle, "receipt artifact differs from the displayed receipt corpus");
    }
    let receiptHead = GENESIS;
    for (let index = 0; index < receipts.length; index += 1) {
      const receipt = asRecord(receipts[index]);
      const body = { seq: index, prev_hash: receiptHead, payload: receipt.payload };
      const entryHash = await sha256Hex(canonicalJson(body));
      if (receipt.seq !== index || receipt.prev_hash !== receiptHead || receipt.entry_hash !== entryHash) {
        return fail(bundle, `receipt chain fails at entry ${index}`);
      }
      receiptHead = entryHash;
    }
    if (replay.receipt_chain_head !== receiptHead) {
      return fail(bundle, "receipt chain head does not close the replay");
    }
    if (replay.run_id !== state.runId || replay.event_count !== state.events.length) {
      return fail(bundle, "replay identity or event count does not match the verified chain");
    }
    const canonicalEvents = asRecords(canonical.payload.events);
    if (!equal(canonicalEvents, state.events.slice(0, -1))) {
      return fail(bundle, "canonical event prefix differs from the browser-verified prefix");
    }
    const semanticSeal = asRecord(canonical.payload.semantic_seal);
    const semanticSealEventId = semanticSeal.event_id;
    const semanticPrefixHead = canonicalEvents.at(-1)?.event_hash;
    const semanticBody = Object.fromEntries(
      Object.entries(semanticSeal).filter(([key]) => !["event_id", "prev_hash", "event_hash"].includes(key)),
    );
    const expectedSemanticEventId = `sha256:${await sha256Hex(canonicalJson(semanticBody))}`;
    const expectedSemanticEventHash = await sha256Hex(canonicalJson({
      ...semanticBody,
      event_id: expectedSemanticEventId,
      prev_hash: semanticPrefixHead,
    }));
    if (semanticSeal.schema !== "ancestral_program_forge_semantic_seal/v1"
      || semanticSeal.run_id !== state.runId
      || semanticSeal.event_type !== "manifest.sealed"
      || semanticSeal.prev_hash !== semanticPrefixHead
      || semanticSealEventId !== expectedSemanticEventId
      || semanticSeal.event_hash !== expectedSemanticEventHash
      || semanticSeal.event_hash !== replay.event_chain_head
      || asRecord(semanticSeal.payload).receipt_chain_head !== receiptHead) {
      return fail(bundle, "semantic seal does not close replay and receipts");
    }
    const shippedEvents = envelope.eventsText.trimEnd().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    if (!equal(shippedEvents, state.events)) {
      return fail(bundle, "event artifact differs from the browser-verified chain");
    }
    const terminal = state.events.at(-1);
    const manifest = bundle.files.find((entry) => entry.path === "v1/manifest.json");
    if (!terminal || terminal.event_type !== "manifest.sealed"
      || asRecord(terminal.payload).manifest_sha256 !== manifest?.sha256
      || asRecord(terminal.payload).receipt_chain_head !== receiptHead) {
      return fail(bundle, "terminal manifest event does not bind manifest and receipts");
    }
    if (!equal(canonical.payload.report, envelope.corpus.report)
      || !equal(canonical.payload.replay_state, replay)
      || !equal(canonical.payload.commitments, envelope.corpus.heldoutCommitments)
      || !equal(canonical.payload.disclosure, envelope.corpus.heldoutDisclosure)) {
      return fail(bundle, "displayed evidence differs from the canonical payload");
    }
    if (!equal(envelope.claimsArtifact, envelope.corpus.claims)) {
      return fail(bundle, "displayed claims differ from the verified claims artifact");
    }
    const inventory = asRecord(envelope.sourceInventoryArtifact);
    const canonicalInventory = asRecord(canonical.payload.source_inventory);
    const inventoryWithoutTrace = { ...inventory, trace_anchor: null };
    const rawTraceAnchor = asRecord(inventory.trace_anchor);
    const semanticTraceAnchor = asRecord(canonical.payload.trace_anchor);
    if (!equal(canonicalInventory, inventoryWithoutTrace)
      || !equal(envelope.corpus.sourceInventory, inventory)
      || rawTraceAnchor.run_id !== state.runId
      || semanticTraceAnchor.run_id !== state.runId
      || rawTraceAnchor.record_count !== semanticTraceAnchor.record_count
      || rawTraceAnchor.final_head !== bundle.trace_chain_head) {
      return fail(bundle, "source inventory does not close the canonical trace anchor");
    }
    const sourceFiles = new Map(
      asRecords(inventory.files).map((entry) => [String(entry.path), entry]),
    );
    for (const [path, entry] of sourceFiles) {
      const source = envelope.corpus.sourceFiles[path];
      if (typeof source !== "string") return fail(bundle, `source body is missing for ${path}`);
      if (await sha256Hex(source) !== entry.file_sha256) return fail(bundle, `source body digest differs for ${path}`);
      const reason = await verifyFile(bundle, `source/${path}`, source);
      if (reason) return fail(bundle, reason);
    }
    for (const event of state.events) {
      const source = sourceFiles.get(event.source_ref.path);
      if (!source || source.file_sha256 !== event.source_ref.file_sha256) {
        return fail(bundle, `event source reference is outside the verified inventory: ${event.event_id}`);
      }
    }
    for (const pulse of envelope.corpus.traceBatch) {
      const source = pulse.path ? sourceFiles.get(pulse.path) : undefined;
      if (pulse.run_id !== state.runId || pulse.path && source?.file_sha256 !== pulse.file_sha256) {
        return fail(bundle, "bounded trace pulse is outside the verified run or source inventory");
      }
    }
    return {
      valid: true,
      bundle,
      reason: null,
      semanticSealEventId,
      semanticSealEventHash: expectedSemanticEventHash,
    };
  } catch (error) {
    return fail(rawBundle, error instanceof Error ? error.message : "evidence verification failed");
  }
}
