import { createHash, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createEd25519Signer } from "../../server/murder/signing";
import { canonicalReceiptBytes } from "./canonical-json";
import { verifyPortableMurderCapsule, type PortableMurderCapsuleFiles } from "./portable-verifier";

const encoder = new TextEncoder();
const sha = (raw: Uint8Array) => createHash("sha256").update(raw).digest("hex");
const json = (value: unknown) => canonicalReceiptBytes(value);
const jsonl = (rows: readonly Record<string, unknown>[]) => encoder.encode(
  rows.map((row) => new TextDecoder().decode(json(row))).join("\n") + "\n",
);

function role(path: string): string {
  if (path === "murder/kernel.wasm") return "murder-kernel";
  if (path === "murder/kernel-manifest.json") return "murder-kernel-manifest";
  if (path === "murder/voice-rules-v2.json") return "murder-rules";
  if (path === "murder/rules-provenance.json") return "murder-rules-provenance";
  if (path === "murder/transcript.jsonl") return "murder-transcript";
  if (path.startsWith("murder/room-receipts/")) return "murder-room-receipt";
  if (path === "murder/conductor-receipt.json") return "murder-conductor-receipt";
  if (path === "murder/render-receipts.jsonl") return "murder-render-receipt";
  if (path === "murder/verification-key.json") return "murder-verification-key";
  if (path === "murder/verify.mjs") return "murder-verifier";
  throw new TypeError(`unmapped fixture path: ${path}`);
}

function rebuildManifest(fixture: PortableMurderCapsuleFiles): void {
  const files = fixture.files;
  const inventory = Object.keys(files)
    .filter((path) => path !== "murder/capsule-manifest.json")
    .sort()
    .map((path) => ({ path, sha256: sha(files[path]), byte_count: files[path].byteLength, role: role(path) }));
  const historyRows = inventory.map(({ path, sha256, byte_count }) => ({ path, sha256, byte_count }));
  const current = JSON.parse(new TextDecoder().decode(files["murder/capsule-manifest.json"])) as Record<string, unknown>;
  const unsigned: Record<string, unknown> = {
    ...current,
    files: inventory,
    history_root_sha256: sha(json(historyRows)),
  };
  delete unsigned.capsule_sha256;
  files["murder/capsule-manifest.json"] = json({
    ...unsigned,
    capsule_sha256: sha(json(unsigned)),
  });
}

function fixture(verdict: "HARMONY" | "DISCORD" = "HARMONY"): PortableMurderCapsuleFiles {
  const { privateKey } = generateKeyPairSync("ed25519");
  const signer = createEd25519Signer({ keyId: "portable-test-key", privateKey });
  const originalBundleBytes = encoder.encode("byte-exact portable Forge bundle fixture");
  const kernel = readFileSync(join(process.cwd(), "..", "kernel", "dist", "murder_kernel.wasm"));
  const rules = readFileSync(join(process.cwd(), "..", "kernel", "rules", "voice-rules-v2.json"));
  const kernelSha = sha(kernel);
  const rulesSha = sha(rules);
  const transcript = Array.from({ length: 33 }, (_, index) => ({
    label: index + 1,
    input_sha256: sha(encoder.encode("immutable-seed-input")),
    output_sha256: sha(encoder.encode(`output-${index + 1}`)),
  }));
  const transcriptBytes = jsonl(transcript);
  let chain = "0".repeat(64);
  const rooms = Array.from({ length: 6 }, (_, index) => {
    const room = index + 1;
    const nextChain = sha(encoder.encode(`chain-${room}`));
    const receipt = signer.sign({
      schema: "murder.receipt/v1",
      session_id: `sha256:${"a".repeat(64)}`,
      run_id: `sha256:${"b".repeat(64)}`,
      prior_chain_head: chain,
      chain_head: nextChain,
      kernel_sha256: kernelSha,
      rules_sha256: rulesSha,
      issued_at: `2026-12-05T0${room}:00:00.000Z`,
      room,
      attempt: 1,
      outcome: "ADMITTED",
      strikes: 0,
      tumbler_labels: room < 6
        ? Array.from({ length: 5 }, (__, label) => index * 5 + label + 1)
        : Array.from({ length: 7 }, (__, label) => label + 26),
      input_sha256: transcript[0].input_sha256,
      output_sha256: sha(encoder.encode(`room-${room}`)),
      verified_event_ids: [`sha256:${room.toString(16).repeat(64)}`],
      forge_replay_checksum: "c".repeat(64),
      forge_event_chain_head: "d".repeat(64),
      next_room: room + 1,
      scramble_commitment_sha256: null,
    });
    chain = nextChain;
    return receipt;
  });
  const conductor = signer.sign({
    schema: "murder.receipt/v1",
    session_id: `sha256:${"a".repeat(64)}`,
    run_id: `sha256:${"b".repeat(64)}`,
    prior_chain_head: chain,
    chain_head: sha(encoder.encode("conductor-chain")),
    kernel_sha256: kernelSha,
    rules_sha256: rulesSha,
    issued_at: "2026-12-05T07:00:00.000Z",
    verdict,
    room_receipt_ids: rooms.map((receipt) => receipt.receipt_id),
    tumbler_transcript_sha256: sha(transcriptBytes),
    forge_bundle_sha256: sha(originalBundleBytes),
    mirror_dossier_sha256: "e".repeat(64),
    proof_layer_sha256: ["1", "2", "3", "4", "5"].map((value) => value.repeat(64)),
    gift_manifest_sha256: "f".repeat(64),
    forge_replay_checksum: "c".repeat(64),
    forge_event_chain_head: "d".repeat(64),
  });
  const files: Record<string, Uint8Array> = {
    "murder/kernel.wasm": kernel,
    "murder/kernel-manifest.json": json({
      schema: "murder.kernel-build/v1",
      wasm_sha256: kernelSha,
      rules_sha256: rulesSha,
    }),
    "murder/voice-rules-v2.json": rules,
    "murder/rules-provenance.json": json({
      schema: "murder.rules-provenance/v1",
      source_sha256: rulesSha,
    }),
    "murder/transcript.jsonl": transcriptBytes,
    "murder/conductor-receipt.json": json(conductor),
    "murder/render-receipts.jsonl": new Uint8Array(),
    "murder/verification-key.json": json(signer.verificationKey),
    "murder/verify.mjs": encoder.encode("// standalone verifier fixture\n"),
  };
  rooms.forEach((receipt, index) => {
    files[`murder/room-receipts/room-${String(index + 1).padStart(2, "0")}.json`] = json(receipt);
  });
  files["murder/capsule-manifest.json"] = json({
    schema: "murder.capsule/v1",
    classification: verdict === "HARMONY" ? "HARMONY" : "SEALED_NEGATIVE",
    generation: 0,
    parent_capsule_sha256: null,
    original_bundle_sha256: sha(originalBundleBytes),
    kernel_sha256: kernelSha,
    rules_sha256: rulesSha,
    transcript_sha256: sha(transcriptBytes),
    room_receipt_ids: rooms.map((receipt) => receipt.receipt_id),
    conductor_receipt_id: conductor.receipt_id,
    render_receipt_ids: [],
    history_root_sha256: "0".repeat(64),
    files: [],
    capsule_sha256: "0".repeat(64),
  });
  const result = { files, originalBundleBytes };
  rebuildManifest(result);
  return result;
}

describe("portable Murder capsule verifier", () => {
  it("verifies HARMONY and sealed-negative capsules offline", async () => {
    await expect(verifyPortableMurderCapsule(fixture())).resolves.toMatchObject({
      verified: true,
      classification: "HARMONY",
    });
    await expect(verifyPortableMurderCapsule(fixture("DISCORD"))).resolves.toMatchObject({
      verified: true,
      classification: "SEALED_NEGATIVE",
    });
  });

  it("rejects missing rooms, transcript reordering, and changed bundle bytes", async () => {
    const missing = fixture();
    delete missing.files["murder/room-receipts/room-06.json"];
    rebuildManifest(missing);
    expect((await verifyPortableMurderCapsule(missing)).errors.join(" ")).toContain("six ordered");

    const reordered = fixture();
    const rows = new TextDecoder().decode(reordered.files["murder/transcript.jsonl"]).trim().split("\n");
    [rows[0], rows[1]] = [rows[1], rows[0]];
    reordered.files["murder/transcript.jsonl"] = encoder.encode(rows.join("\n") + "\n");
    rebuildManifest(reordered);
    expect((await verifyPortableMurderCapsule(reordered)).errors.join(" ")).toContain("1 through 33");

    const changedBundle = fixture();
    changedBundle.originalBundleBytes = encoder.encode("mutated bundle");
    expect((await verifyPortableMurderCapsule(changedBundle)).errors.join(" ")).toContain("original Forge bundle");
  });

  it("rejects an invalid Conductor signature and a wrong kernel hash", async () => {
    const invalidSignature = fixture();
    const conductor = JSON.parse(new TextDecoder().decode(invalidSignature.files["murder/conductor-receipt.json"]));
    conductor.signature = "0".repeat(128);
    invalidSignature.files["murder/conductor-receipt.json"] = json(conductor);
    rebuildManifest(invalidSignature);
    expect((await verifyPortableMurderCapsule(invalidSignature)).errors.join(" ")).toContain("Conductor signature");

    const wrongKernel = fixture();
    const wrongConductor = JSON.parse(new TextDecoder().decode(wrongKernel.files["murder/conductor-receipt.json"]));
    wrongConductor.kernel_sha256 = "0".repeat(64);
    wrongKernel.files["murder/conductor-receipt.json"] = json(wrongConductor);
    rebuildManifest(wrongKernel);
    expect((await verifyPortableMurderCapsule(wrongKernel)).errors.join(" ")).toContain("Conductor");
  });

  it("rejects an authentically signed HARMONY over a SCAR room", async () => {
    const candidate = fixture();
    const room = JSON.parse(new TextDecoder().decode(candidate.files["murder/room-receipts/room-01.json"]));
    room.outcome = "SCAR";
    candidate.files["murder/room-receipts/room-01.json"] = json(room);
    rebuildManifest(candidate);
    const result = await verifyPortableMurderCapsule(candidate);
    expect(result.verified).toBe(false);
    expect(result.errors.join(" ")).toMatch(/signature|ADMITTED/);
  });
});
