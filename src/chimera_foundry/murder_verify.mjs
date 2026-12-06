#!/usr/bin/env node
// Standalone Wren-gift + Murder-capsule verifier. Node 20+; no network or packages.
import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const RULES_SHA256 = "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2";
const MANIFEST_PATH = "murder/capsule-manifest.json";
const sha = (raw) => createHash("sha256").update(raw).digest("hex");
const canonical = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
};
const bytes = (value) => Buffer.from(canonical(value));
const fail = (message) => { throw new Error(message); };
const required = (condition, message) => { if (!condition) fail(message); };
const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), ".."));
const read = (path) => readFileSync(join(root, path));
const parseCanonical = (path) => {
  const raw = read(path);
  const value = JSON.parse(raw);
  required(Buffer.compare(bytes(value), raw) === 0, `${path} is not canonical JSON`);
  return value;
};
const parseJsonl = (path) => {
  const raw = read(path);
  if (raw.length === 0) return [];
  const text = raw.toString("utf8");
  required(text.endsWith("\n"), `${path} must end with a newline`);
  return text.slice(0, -1).split("\n").map((line, index) => {
    const value = JSON.parse(line);
    required(canonical(value) === line, `${path}/${index} is not canonical JSON`);
    return value;
  });
};
const walk = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const absolute = join(directory, entry.name);
  const stat = lstatSync(absolute);
  required(!stat.isSymbolicLink(), `gift contains a symlink: ${relative(root, absolute)}`);
  if (stat.isDirectory()) return walk(absolute);
  required(stat.isFile(), `gift contains a non-file: ${relative(root, absolute)}`);
  return [relative(root, absolute).split(sep).join("/")];
});

try {
  const actualPaths = walk(root).sort();
  const gift = parseCanonical("GIFT_MANIFEST.json");
  required(gift.schema === "chimera_foundry.wren_gift_manifest/v1", "gift manifest schema changed");
  const giftUnsigned = { ...gift };
  delete giftUnsigned.gift_root_digest;
  const giftDomain = Buffer.from("chimera-foundry-contract-v1\0chimera_foundry.wren_gift_root/v1\0");
  required(gift.gift_root_digest === `sha256:${sha(Buffer.concat([giftDomain, bytes(giftUnsigned)]))}`, "gift root digest does not match");
  const giftPaths = ["GIFT_MANIFEST.json"];
  const giftByPath = new Map();
  for (const item of gift.files) {
    required(!giftByPath.has(item.path), `gift inventory repeats ${item.path}`);
    const raw = read(item.path);
    required(sha(raw) === item.sha256.slice(7) && raw.length === item.byte_count, `gift inventory mismatch: ${item.path}`);
    giftByPath.set(item.path, item);
    giftPaths.push(item.path);
  }
  required(JSON.stringify(actualPaths) === JSON.stringify(giftPaths.sort()), "gift exact inventory does not match manifest");

  const manifestRaw = read(MANIFEST_PATH);
  const manifest = parseCanonical(MANIFEST_PATH);
  required(manifest.schema === "murder.capsule/v1", "Murder capsule schema changed");
  const unsigned = { ...manifest };
  delete unsigned.capsule_sha256;
  required(manifest.capsule_sha256 === sha(bytes(unsigned)), "capsule root digest does not match");
  const declared = new Map();
  for (const item of manifest.files) {
    required(!declared.has(item.path), `duplicate capsule path: ${item.path}`);
    const raw = read(item.path);
    required(sha(raw) === item.sha256 && raw.length === item.byte_count, `capsule file mismatch: ${item.path}`);
    declared.set(item.path, item);
  }
  const murderPaths = actualPaths.filter((path) => path.startsWith("murder/")).sort();
  required(JSON.stringify(murderPaths) === JSON.stringify([MANIFEST_PATH, ...declared.keys()].sort()), "capsule exact inventory does not match manifest");
  const giftCapsule = giftByPath.get(MANIFEST_PATH);
  required(giftCapsule && giftCapsule.sha256 === `sha256:${sha(manifestRaw)}`, "gift manifest does not bind Murder capsule manifest");

  const historyRows = [...declared.keys()].filter((path) => !path.startsWith("murder/descendants/")).sort()
    .map((path) => ({ path, sha256: sha(read(path)), byte_count: read(path).length }));
  required(manifest.history_root_sha256 === sha(bytes(historyRows)), "capsule history root does not match");
  const bundle = read("forge/verified-bundle.zip");
  required(sha(bundle) === manifest.original_bundle_sha256, "original Forge bundle digest does not match");

  const kernel = read("murder/kernel.wasm");
  const rules = read("murder/voice-rules-v2.json");
  const kernelSha = sha(kernel);
  const rulesSha = sha(rules);
  required(rulesSha === RULES_SHA256, "rules bytes do not match the pinned 33 Voices catalog");
  required(manifest.kernel_sha256 === kernelSha && manifest.rules_sha256 === rulesSha, "capsule kernel or rules digest does not match");
  const kernelManifest = parseCanonical("murder/kernel-manifest.json");
  required(kernelManifest.wasm_sha256 === kernelSha && kernelManifest.rules_sha256 === rulesSha, "kernel build manifest does not bind exact kernel and rules");
  const provenance = parseCanonical("murder/rules-provenance.json");
  required(provenance.source_sha256 === rulesSha, "rules provenance does not bind exact rules");
  const transcript = parseJsonl("murder/transcript.jsonl");
  required(transcript.length === 33 && transcript.every((row, index) => row.label === index + 1), "transcript labels are not exactly 1 through 33 in order");
  required(transcript.every((row) => /^[0-9a-f]{64}$/.test(row.input_sha256) && /^[0-9a-f]{64}$/.test(row.output_sha256)), "transcript input or output digest is invalid");
  required(new Set(transcript.map((row) => row.input_sha256)).size === 1, "transcript input digest is not immutable");
  const transcriptSha = sha(read("murder/transcript.jsonl"));
  required(manifest.transcript_sha256 === transcriptSha, "capsule transcript digest does not match");

  const key = parseCanonical("murder/verification-key.json");
  required(key.algorithm === "Ed25519", "Murder verification key is not Ed25519");
  const publicKey = createPublicKey({ key: Buffer.from(key.spki_base64, "base64"), format: "der", type: "spki" });
  const verifyReceipt = (receipt, label) => {
    required(receipt.key_id === key.key_id, `${label} key ID does not match`);
    const signable = { ...receipt };
    const signature = signable.signature;
    delete signable.signature;
    const identity = { ...signable };
    delete identity.receipt_id;
    required(receipt.receipt_id === `sha256:${sha(bytes(identity))}`, `${label} receipt ID does not match`);
    required(verifySignature(null, bytes(signable), publicKey, Buffer.from(signature, "hex")), `${label} signature does not verify`);
    required(receipt.kernel_sha256 === kernelSha && receipt.rules_sha256 === rulesSha, `${label} kernel or rules digest does not match`);
  };
  const roomPaths = [...declared.keys()].filter((path) => path.startsWith("murder/room-receipts/")).sort();
  required(roomPaths.every((path) => /^murder\/room-receipts\/room-0[1-6]\.json$/.test(path)), "room receipt path is outside the contract");
  const roomReceipts = roomPaths.map((path, index) => {
    const receipt = parseCanonical(path);
    verifyReceipt(receipt, `Room ${index + 1}`);
    return receipt;
  });
  const conductor = parseCanonical("murder/conductor-receipt.json");
  verifyReceipt(conductor, "Conductor");
  required(conductor.forge_bundle_sha256 === sha(bundle), "Conductor bundle digest does not match");
  required(conductor.tumbler_transcript_sha256 === transcriptSha, "Conductor transcript digest does not match");
  required(roomReceipts.every((receipt) => receipt.session_id === conductor.session_id && receipt.run_id === conductor.run_id), "room receipts and Conductor do not share one session and run");
  required(roomReceipts.length === 6 && roomReceipts.every((receipt, index) => receipt.room === index + 1), "capsule does not have six ordered room receipts");
  if (conductor.verdict === "HARMONY") {
    required(roomReceipts.every((receipt) => receipt.outcome === "ADMITTED"), "HARMONY does not have six ADMITTED room receipts");
    required(JSON.stringify(conductor.room_receipt_ids) === JSON.stringify(roomReceipts.map((receipt) => receipt.receipt_id)), "HARMONY room receipt IDs do not match");
  }
  const expectedTumblers = {
    1: [1, 2, 3, 4, 5], 2: [6, 7, 8, 9, 10], 3: [11, 12, 13, 14, 15],
    4: [16, 17, 18, 19, 20], 5: [21, 22, 23, 24, 25], 6: [26, 27, 28, 29, 30, 31, 32],
  };
  required(roomReceipts.every((receipt) => JSON.stringify(receipt.tumbler_labels) === JSON.stringify(expectedTumblers[receipt.room])), "room receipt tumbler range changed");
  required(roomReceipts.every((receipt) => receipt.input_sha256 === transcript[0].input_sha256), "room receipts do not bind the immutable transcript input");
  required(roomReceipts.every((receipt, index) => index === 0 || receipt.prior_chain_head === roomReceipts[index - 1].chain_head), "room receipt chain is disconnected");
  required(roomReceipts.length === 0 || conductor.prior_chain_head === roomReceipts.at(-1).chain_head, "Conductor receipt chain is disconnected");
  required(new Set(roomReceipts.map((receipt) => receipt.receipt_id)).size === roomReceipts.length, "room receipt identity repeats");
  const expected = conductor.verdict === "HARMONY" ? "HARMONY" : "SEALED_NEGATIVE";
  required(manifest.classification === expected, "capsule classification does not match Conductor verdict");
  required(gift.classification === (expected === "HARMONY" ? "ADMITTED_OPERATOR" : "SEALED_NEGATIVE"), "gift classification does not match capsule");
  required(JSON.stringify(manifest.room_receipt_ids) === JSON.stringify(roomReceipts.map((receipt) => receipt.receipt_id)), "capsule room receipt list changed");
  required(manifest.conductor_receipt_id === conductor.receipt_id, "capsule Conductor receipt changed");

  const authorityIds = new Set([...roomReceipts.map((receipt) => receipt.receipt_id), conductor.receipt_id]);
  const renderReceipts = parseJsonl("murder/render-receipts.jsonl");
  renderReceipts.forEach((receipt, index) => {
    verifyReceipt(receipt, `Render ${index + 1}`);
    required(authorityIds.has(receipt.authority_receipt_id), `Render ${index + 1} cites unknown authority`);
    required(receipt.presentation_only === true && receipt.evidence_authority === false && receipt.unlock_authority === false, `Render ${index + 1} exceeds presentation authority`);
    required(receipt.cue_state !== "HARMONY" || conductor.verdict === "HARMONY", `Render ${index + 1} has no HARMONY authority`);
  });
  required(JSON.stringify(manifest.render_receipt_ids) === JSON.stringify(renderReceipts.map((receipt) => receipt.receipt_id)), "capsule render receipt list changed");

  const descendantPaths = [...declared.keys()].filter((path) => path.startsWith("murder/descendants/receipts/")).sort();
  required(Number.isInteger(manifest.generation) && manifest.generation >= 0, "capsule generation is invalid");
  if (manifest.generation === 0) {
    required(manifest.parent_capsule_sha256 === null && descendantPaths.length === 0, "generation-zero capsule has descendant state");
  } else {
    required(descendantPaths.length === manifest.generation, "descendant generation does not match receipt count");
    let previous = null;
    descendantPaths.forEach((path, index) => {
      const receipt = parseCanonical(path);
      required(receipt.schema === "murder.descendant/v1" && receipt.sequence === index + 1, `descendant ${index + 1} is invalid or out of order`);
      required(receipt.previous_descendant_sha256 === previous, `descendant ${index + 1} chain changed`);
      required(sha(read(receipt.evidence_path)) === receipt.evidence_sha256, `descendant ${index + 1} evidence digest changed`);
      if (index + 1 === manifest.generation) required(receipt.parent_capsule_sha256 === manifest.parent_capsule_sha256, "latest descendant does not bind its parent capsule");
      previous = sha(read(path));
    });
  }
  process.stdout.write(`${JSON.stringify({ status: "VERIFIED", gift_root_digest: gift.gift_root_digest, capsule_sha256: manifest.capsule_sha256, classification: manifest.classification })}\n`);
} catch (error) {
  process.stdout.write(`${JSON.stringify({ status: "REJECTED", errors: [error instanceof Error ? error.message : String(error)] })}\n`);
  process.exitCode = 1;
}
