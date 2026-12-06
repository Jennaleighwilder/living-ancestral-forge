import {
  ConductorReceiptSchema,
  MurderRoomReceiptSchema,
  MurderVerificationKeySchema,
  SensoryRenderReceiptSchema,
  type ConductorReceipt,
  type MurderRoomReceipt,
  type MurderVerificationKey,
  type SensoryRenderReceipt,
} from "./contracts";
import { canonicalReceiptBytes } from "./canonical-json";
import { verifyMurderReceipt } from "./verify-receipt";

const MANIFEST_PATH = "murder/capsule-manifest.json";
const RULES_SHA256 = "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2";

export interface PortableMurderCapsuleFiles {
  files: Record<string, Uint8Array>;
  originalBundleBytes: Uint8Array;
}

export interface PortableMurderVerification {
  readonly verified: boolean;
  readonly capsuleSha256: string | null;
  readonly classification: "HARMONY" | "SEALED_NEGATIVE" | null;
  readonly errors: readonly string[];
}

type JsonObject = Record<string, unknown>;

function isBytes(value: unknown): value is Uint8Array {
  return ArrayBuffer.isView(value) && (value as Uint8Array).BYTES_PER_ELEMENT === 1;
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((value, index) => value === right[index]);
}

function arrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function sha256(raw: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", arrayBuffer(raw));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new TypeError(message);
}

function parseCanonicalJson(raw: Uint8Array, path: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch (error) {
    throw new TypeError(`${path} is invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  requireCondition(value !== null && typeof value === "object" && !Array.isArray(value), `${path} must be an object`);
  requireCondition(equalBytes(canonicalReceiptBytes(value), raw), `${path} must be canonical JSON`);
  return value as JsonObject;
}

function parseJsonl(raw: Uint8Array, path: string): JsonObject[] {
  if (raw.byteLength === 0) return [];
  const text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  requireCondition(text.endsWith("\n"), `${path} must end with a newline`);
  return text.slice(0, -1).split("\n").map((line, index) => (
    parseCanonicalJson(new TextEncoder().encode(line), `${path}/${index}`)
  ));
}

function role(path: string): string {
  if (path === "murder/kernel.wasm") return "murder-kernel";
  if (path === "murder/kernel-manifest.json") return "murder-kernel-manifest";
  if (path === "murder/voice-rules-v2.json") return "murder-rules";
  if (path === "murder/rules-provenance.json") return "murder-rules-provenance";
  if (path === "murder/transcript.jsonl") return "murder-transcript";
  if (/^murder\/room-receipts\/room-0[1-6]\.json$/.test(path)) return "murder-room-receipt";
  if (path === "murder/conductor-receipt.json") return "murder-conductor-receipt";
  if (path === "murder/render-receipts.jsonl") return "murder-render-receipt";
  if (path === "murder/verification-key.json") return "murder-verification-key";
  if (path === "murder/verify.mjs") return "murder-verifier";
  if (path.startsWith("murder/descendants/receipts/") && path.endsWith(".json")) return "murder-descendant-receipt";
  if (path.startsWith("murder/descendants/evidence/")) return "murder-descendant-evidence";
  throw new TypeError(`unknown Murder capsule path: ${path}`);
}

async function historyRoot(files: Record<string, Uint8Array>): Promise<string> {
  const rows = await Promise.all(Object.keys(files)
    .filter((path) => path !== MANIFEST_PATH && !path.startsWith("murder/descendants/"))
    .sort()
    .map(async (path) => ({
      path,
      sha256: await sha256(files[path]),
      byte_count: files[path].byteLength,
    })));
  return sha256(canonicalReceiptBytes(rows));
}

async function verifiedReceipt<T extends JsonObject>(
  raw: JsonObject,
  key: MurderVerificationKey,
  label: string,
  parse: (value: unknown) => T,
): Promise<T> {
  requireCondition(await verifyMurderReceipt(raw, key), `${label} signature does not verify`);
  try {
    return parse(raw);
  } catch (error) {
    throw new TypeError(`${label} receipt contract failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function verifyPortableMurderCapsule(
  input: PortableMurderCapsuleFiles,
): Promise<PortableMurderVerification> {
  let capsuleSha256: string | null = null;
  let classification: "HARMONY" | "SEALED_NEGATIVE" | null = null;
  try {
    requireCondition(input !== null && typeof input === "object", "portable Murder capsule input is absent");
    const files = input.files;
    requireCondition(files !== null && typeof files === "object", "portable Murder capsule files are absent");
    requireCondition(isBytes(files[MANIFEST_PATH]), "Murder capsule manifest is missing");
    const manifest = parseCanonicalJson(files[MANIFEST_PATH], MANIFEST_PATH);
    requireCondition(manifest.schema === "murder.capsule/v1", "Murder capsule schema changed");
    requireCondition(typeof manifest.capsule_sha256 === "string" && /^[0-9a-f]{64}$/.test(manifest.capsule_sha256), "Murder capsule root digest is invalid");
    capsuleSha256 = manifest.capsule_sha256;
    const unsigned = { ...manifest };
    delete unsigned.capsule_sha256;
    requireCondition(await sha256(canonicalReceiptBytes(unsigned)) === capsuleSha256, "Murder capsule root digest does not match");

    requireCondition(Array.isArray(manifest.files) && manifest.files.length > 0, "Murder capsule inventory is absent");
    const paths: string[] = [];
    for (const [index, value] of manifest.files.entries()) {
      requireCondition(value !== null && typeof value === "object" && !Array.isArray(value), `Murder capsule inventory row ${index} is invalid`);
      const item = value as JsonObject;
      requireCondition(typeof item.path === "string" && isBytes(files[item.path]), `Murder capsule inventory path ${index} is invalid`);
      const raw = files[item.path];
      requireCondition(item.sha256 === await sha256(raw), `Murder capsule file digest mismatch: ${item.path}`);
      requireCondition(item.byte_count === raw.byteLength, `Murder capsule byte count mismatch: ${item.path}`);
      requireCondition(item.role === role(item.path), `Murder capsule role mismatch: ${item.path}`);
      paths.push(item.path);
    }
    requireCondition(paths.every((path, index) => index === 0 || paths[index - 1] < path), "Murder capsule inventory is not path-sorted or repeats a path");
    const actualPaths = Object.keys(files).sort();
    const expectedPaths = [MANIFEST_PATH, ...paths].sort();
    requireCondition(JSON.stringify(actualPaths) === JSON.stringify(expectedPaths), "Murder capsule exact inventory does not match manifest");
    requireCondition(manifest.history_root_sha256 === await historyRoot(files), "Murder capsule history root does not match");
    const bundleSha = await sha256(input.originalBundleBytes);
    requireCondition(manifest.original_bundle_sha256 === bundleSha, "original Forge bundle digest does not match Murder capsule");

    const kernelSha = await sha256(files["murder/kernel.wasm"]);
    const rulesSha = await sha256(files["murder/voice-rules-v2.json"]);
    requireCondition(rulesSha === RULES_SHA256, "rules bytes do not match the pinned 33 Voices catalog");
    requireCondition(manifest.kernel_sha256 === kernelSha, "Murder capsule kernel digest changed");
    requireCondition(manifest.rules_sha256 === rulesSha, "Murder capsule rules digest changed");
    const kernelManifest = parseCanonicalJson(files["murder/kernel-manifest.json"], "murder/kernel-manifest.json");
    requireCondition(kernelManifest.wasm_sha256 === kernelSha, "kernel manifest digest does not match kernel bytes");
    requireCondition(kernelManifest.rules_sha256 === rulesSha, "kernel manifest rules digest does not match rules bytes");
    const provenance = parseCanonicalJson(files["murder/rules-provenance.json"], "murder/rules-provenance.json");
    requireCondition(provenance.source_sha256 === rulesSha, "rules provenance does not match rules bytes");

    const transcriptRaw = files["murder/transcript.jsonl"];
    const transcript = parseJsonl(transcriptRaw, "murder/transcript.jsonl");
    requireCondition(
      transcript.length === 33 && transcript.every((row, index) => row.label === index + 1),
      "transcript labels must be exactly 1 through 33 in order",
    );
    requireCondition(
      transcript.every((row) => typeof row.input_sha256 === "string" && /^[0-9a-f]{64}$/.test(row.input_sha256)
        && typeof row.output_sha256 === "string" && /^[0-9a-f]{64}$/.test(row.output_sha256)),
      "transcript input or output digest is invalid",
    );
    requireCondition(
      new Set(transcript.map((row) => row.input_sha256)).size === 1,
      "transcript input digest is not immutable",
    );
    const transcriptSha = await sha256(transcriptRaw);
    requireCondition(manifest.transcript_sha256 === transcriptSha, "Murder capsule transcript digest changed");

    const verificationKey = MurderVerificationKeySchema.parse(
      parseCanonicalJson(files["murder/verification-key.json"], "murder/verification-key.json"),
    );
    const roomPaths = paths.filter((path) => path.startsWith("murder/room-receipts/")).sort();
    const rooms: MurderRoomReceipt[] = [];
    for (const [index, path] of roomPaths.entries()) {
      const receipt = await verifiedReceipt(
        parseCanonicalJson(files[path], path),
        verificationKey,
        `Room ${index + 1}`,
        (value) => MurderRoomReceiptSchema.parse(value),
      );
      requireCondition(receipt.kernel_sha256 === kernelSha, `Room ${index + 1} kernel digest does not match capsule`);
      requireCondition(receipt.rules_sha256 === rulesSha, `Room ${index + 1} rules digest does not match capsule`);
      rooms.push(receipt);
    }
    const conductor = await verifiedReceipt(
      parseCanonicalJson(files["murder/conductor-receipt.json"], "murder/conductor-receipt.json"),
      verificationKey,
      "Conductor",
      (value) => ConductorReceiptSchema.parse(value),
    ) as ConductorReceipt;
    requireCondition(conductor.kernel_sha256 === kernelSha, "Conductor kernel digest does not match capsule");
    requireCondition(conductor.rules_sha256 === rulesSha, "Conductor rules digest does not match capsule");
    requireCondition(conductor.forge_bundle_sha256 === bundleSha, "Conductor original Forge bundle digest does not match");
    requireCondition(conductor.tumbler_transcript_sha256 === transcriptSha, "Conductor transcript digest does not match");
    requireCondition(
      rooms.length === 6 && rooms.every((receipt, index) => receipt.room === index + 1),
      "capsule requires six ordered room receipts",
    );
    if (conductor.verdict === "HARMONY") {
      requireCondition(rooms.every((receipt) => receipt.outcome === "ADMITTED"), "HARMONY requires every room receipt to be ADMITTED");
      requireCondition(
        JSON.stringify(conductor.room_receipt_ids) === JSON.stringify(rooms.map((receipt) => receipt.receipt_id)),
        "HARMONY Conductor room receipt IDs do not match",
      );
      classification = "HARMONY";
    } else {
      classification = "SEALED_NEGATIVE";
    }
    const expectedTumblers: Record<number, readonly number[]> = {
      1: [1, 2, 3, 4, 5],
      2: [6, 7, 8, 9, 10],
      3: [11, 12, 13, 14, 15],
      4: [16, 17, 18, 19, 20],
      5: [21, 22, 23, 24, 25],
      6: [26, 27, 28, 29, 30, 31, 32],
    };
    requireCondition(
      rooms.every((receipt) => receipt.session_id === conductor.session_id && receipt.run_id === conductor.run_id),
      "room receipts and Conductor do not share one session and run",
    );
    requireCondition(
      rooms.every((receipt) => JSON.stringify(receipt.tumbler_labels) === JSON.stringify(expectedTumblers[receipt.room])),
      "room receipt tumbler range changed",
    );
    requireCondition(
      rooms.every((receipt) => receipt.input_sha256 === transcript[0].input_sha256),
      "room receipts do not bind the immutable transcript input",
    );
    requireCondition(
      rooms.every((receipt, index) => index === 0 || receipt.prior_chain_head === rooms[index - 1].chain_head),
      "room receipt chain is disconnected",
    );
    requireCondition(conductor.prior_chain_head === rooms.at(-1)?.chain_head, "Conductor receipt chain is disconnected");
    requireCondition(new Set(rooms.map((receipt) => receipt.receipt_id)).size === rooms.length, "room receipt identity repeats");
    requireCondition(manifest.classification === classification, "Murder capsule classification does not match Conductor verdict");
    requireCondition(
      JSON.stringify(manifest.room_receipt_ids) === JSON.stringify(rooms.map((receipt) => receipt.receipt_id)),
      "Murder capsule room receipt list changed",
    );
    requireCondition(manifest.conductor_receipt_id === conductor.receipt_id, "Murder capsule Conductor receipt changed");

    const renderRows = parseJsonl(files["murder/render-receipts.jsonl"], "murder/render-receipts.jsonl");
    const authorityIds = new Set([...rooms.map((receipt) => receipt.receipt_id), conductor.receipt_id]);
    const renders: SensoryRenderReceipt[] = [];
    for (const [index, row] of renderRows.entries()) {
      const receipt = await verifiedReceipt(
        row,
        verificationKey,
        `Render ${index + 1}`,
        (value) => SensoryRenderReceiptSchema.parse(value),
      );
      requireCondition(receipt.kernel_sha256 === kernelSha && receipt.rules_sha256 === rulesSha, `Render ${index + 1} kernel or rules digest does not match capsule`);
      requireCondition(authorityIds.has(receipt.authority_receipt_id), `Render ${index + 1} cites unknown authority`);
      requireCondition(receipt.presentation_only && !receipt.evidence_authority && !receipt.unlock_authority, `Render ${index + 1} exceeds presentation authority`);
      requireCondition(receipt.cue_state !== "HARMONY" || conductor.verdict === "HARMONY", `Render ${index + 1} has no HARMONY authority`);
      renders.push(receipt);
    }
    requireCondition(
      JSON.stringify(manifest.render_receipt_ids) === JSON.stringify(renders.map((receipt) => receipt.receipt_id)),
      "Murder capsule render receipt list changed",
    );

    const generation = manifest.generation;
    requireCondition(Number.isInteger(generation) && (generation as number) >= 0, "Murder capsule generation is invalid");
    if (generation === 0) {
      requireCondition(manifest.parent_capsule_sha256 === null, "generation-zero Murder capsule cannot have a parent");
    } else {
      requireCondition(typeof manifest.parent_capsule_sha256 === "string" && /^[0-9a-f]{64}$/.test(manifest.parent_capsule_sha256), "descendant Murder capsule parent digest is invalid");
      const descendantPaths = paths.filter((path) => path.startsWith("murder/descendants/receipts/")).sort();
      requireCondition(descendantPaths.length === generation, "Murder descendant generation does not match appended receipts");
      let previous: string | null = null;
      for (const [index, path] of descendantPaths.entries()) {
        const receipt = parseCanonicalJson(files[path], path);
        requireCondition(receipt.schema === "murder.descendant/v1" && receipt.sequence === index + 1, `Murder descendant ${index + 1} is invalid or out of order`);
        requireCondition(receipt.previous_descendant_sha256 === previous, `Murder descendant ${index + 1} chain changed`);
        requireCondition(typeof receipt.evidence_path === "string" && isBytes(files[receipt.evidence_path]), `Murder descendant ${index + 1} evidence is missing`);
        requireCondition(receipt.evidence_sha256 === await sha256(files[receipt.evidence_path]), `Murder descendant ${index + 1} evidence digest changed`);
        if (index + 1 === generation) {
          requireCondition(receipt.parent_capsule_sha256 === manifest.parent_capsule_sha256, "latest Murder descendant does not bind its parent capsule");
        }
        previous = await sha256(files[path]);
      }
    }
    return { verified: true, capsuleSha256, classification, errors: [] };
  } catch (error) {
    return {
      verified: false,
      capsuleSha256,
      classification,
      errors: [error instanceof Error ? error.message : String(error)],
    };
  }
}
