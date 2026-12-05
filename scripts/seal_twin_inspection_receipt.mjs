import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceManifestPath = "media/stop-motion/production/twin-inspection/source-manifest.json";
const contractRegistryPath = "media-production/contracts/initial-cues.json";
const fixturePath = "web/src/lib/schemas/fixtures.ts";

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}

function absolute(relativePath) {
  const path = resolve(root, relativePath);
  if (path !== root && !path.startsWith(`${root}${sep}`)) throw new Error(`path escapes repository: ${relativePath}`);
  return path;
}

async function json(relativePath) {
  return JSON.parse(await readFile(absolute(relativePath), "utf8"));
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function receiptDopeSheet(source) {
  const prefix = "media-production/";
  if (!source.dope_sheet.path.startsWith(prefix)) throw new Error("source manifest dope-sheet path is outside media-production");
  return { path: source.dope_sheet.path.slice(prefix.length), sha256: source.dope_sheet.sha256 };
}

async function verifiedInputs() {
  const [source, registry, fixtureText] = await Promise.all([
    json(sourceManifestPath),
    json(contractRegistryPath),
    readFile(absolute(fixturePath), "utf8"),
  ]);
  const contract = registry.contracts.find((candidate) => candidate.cue_id === "twin-inspection");
  if (!contract || source.cue_id !== contract.cue_id) throw new Error("Room II source cue is not the registered twin-inspection contract");
  const dopeBytes = await readFile(absolute(source.dope_sheet.path));
  if (sha256(dopeBytes) !== source.dope_sheet.sha256) throw new Error("Room II source manifest has a stale dope-sheet hash");
  const dope = JSON.parse(dopeBytes);
  const rendererBytes = await readFile(absolute(source.renderer.path));
  if (sha256(rendererBytes) !== source.renderer.sha256) throw new Error("Room II source manifest has a stale renderer hash");
  if (source.production_method !== "authored_cut_paper" || source.automated_interpolation !== false || source.external_pixel_sources.length !== 0) {
    throw new Error("Room II evidence motion must be original cut-paper layers with no external pixels or interpolation");
  }
  if (dope.production_status !== "ACCEPTED") throw new Error("Room II capture packet is not accepted");
  for (const field of ["contract_id", "cue_id", "event_type", "actor", "frame_count", "fps"]) {
    if (dope[field] !== contract[field]) throw new Error(`${field} differs between Room II contract and capture packet`);
  }
  if (JSON.stringify(dope.safe_cuts) !== JSON.stringify(contract.safe_cuts)) throw new Error("Room II safe cuts differ from the registered contract");
  if (source.frame_count !== contract.frame_count || source.fps !== contract.fps || source.frames.length !== contract.frame_count) {
    throw new Error("Room II source-frame timing differs from the registered contract");
  }
  for (const [index, frame] of source.frames.entries()) {
    if (frame.frame !== index) throw new Error("Room II source frames are not contiguous");
    const bytes = await readFile(absolute(frame.path));
    if (sha256(bytes) !== frame.sha256 || bytes.byteLength !== frame.byte_count) throw new Error(`Room II source frame ${index} differs from its manifest`);
  }
  const eventMatch = fixtureText.match(/"event_id":\s*"([^"]+)"\s*,\s*\n\s*"event_type":\s*"children\.ranked"/);
  if (!eventMatch) throw new Error("the sealed children.ranked evidence event is absent");
  return { source, contract, eventId: eventMatch[1] };
}

function atlasInput({ source, contract }) {
  return {
    schema: "living_ancestral_forge_atlas_input/v1",
    contract_id: contract.contract_id,
    cue_map_version: contract.cue_map_version,
    cue_id: contract.cue_id,
    event_type: contract.event_type,
    actor: contract.actor,
    states: contract.states,
    frame_count: contract.frame_count,
    fps: contract.fps,
    safe_cuts: contract.safe_cuts,
    dope_sheet: receiptDopeSheet(source),
    capture: contract.capture,
    source_frames: source.frames.map(({ frame, path, sha256: digest }) => ({ frame, path, sha256: digest })),
  };
}

async function verifiedExports(build) {
  if (!Array.isArray(build.exports) || build.exports.length !== 5) throw new Error("Room II atlas build must contain motion, poster, and three stills");
  for (const asset of build.exports) {
    const bytes = await readFile(absolute(`web/public/${asset.path}`));
    if (sha256(bytes) !== asset.sha256 || bytes.byteLength !== asset.byte_count) {
      throw new Error(`Room II runtime export ${asset.path} differs from its atlas build record`);
    }
  }
  return build.exports;
}

const inputs = await verifiedInputs();
if (process.argv.includes("--check")) {
  console.log(`Room II custody ready; ${inputs.source.frames.length} source frames; accepted packet; sealed children.ranked evidence`);
  process.exit(0);
}

const atlasInputOutput = argument("--write-atlas-input");
if (atlasInputOutput) {
  await mkdir(dirname(absolute(atlasInputOutput)), { recursive: true });
  await writeFile(absolute(atlasInputOutput), `${JSON.stringify(atlasInput(inputs), null, 2)}\n`);
  console.log(atlasInputOutput);
  process.exit(0);
}

const atlasBuildPath = argument("--seal");
const receiptOutput = argument("--output");
if (!atlasBuildPath || !receiptOutput) {
  console.error("usage: node scripts/seal_twin_inspection_receipt.mjs --check | --write-atlas-input <path> | --seal <atlas-build.json> --output <receipt.json>");
  process.exit(2);
}
const build = await json(atlasBuildPath);
if (build.cue_id !== inputs.contract.cue_id || build.frame_count !== inputs.contract.frame_count) throw new Error("Room II atlas build identity or timing differs");
const exports = await verifiedExports(build);
const receipt = {
  schema: "living_ancestral_forge_asset_receipt/v1",
  contract_id: inputs.contract.contract_id,
  cue_map_version: inputs.contract.cue_map_version,
  cue_id: inputs.contract.cue_id,
  event_type: inputs.contract.event_type,
  actor: inputs.contract.actor,
  states: inputs.contract.states,
  frame_count: inputs.contract.frame_count,
  fps: inputs.contract.fps,
  safe_cuts: inputs.contract.safe_cuts,
  dope_sheet: receiptDopeSheet(inputs.source),
  capture: inputs.contract.capture,
  source_frames: inputs.source.frames.map(({ frame, path, sha256: digest }) => ({ frame, path, sha256: digest })),
  exports,
  licenses: [{
    asset: "Room II control twins, five candidate cards, ancestry threads, and nursery cut-paper layers",
    holder: "Wren Research project",
    terms: "original locally authored project asset; no external pixel sources",
  }],
  evidence_mapping: { event_ids: [inputs.eventId], evidence_refs: inputs.contract.evidence_mapping.evidence_refs },
};
await mkdir(dirname(absolute(receiptOutput)), { recursive: true });
await writeFile(absolute(receiptOutput), `${JSON.stringify(receipt, null, 2)}\n`);
console.log(JSON.stringify({ receipt: receiptOutput, sha256: sha256(await readFile(absolute(receiptOutput))), exports: exports.length }, null, 2));
