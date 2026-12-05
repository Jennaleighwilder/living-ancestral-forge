import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const registryPath = "media-production/contracts/initial-cues.json";
const fixturePath = "web/src/lib/schemas/fixtures.ts";

function argument(name) { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : null; }
function absolute(path) { const target = resolve(root, path); if (target !== root && !target.startsWith(`${root}${sep}`)) throw new Error(`path escapes repository: ${path}`); return target; }
async function json(path) { return JSON.parse(await readFile(absolute(path), "utf8")); }
function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
function receiptDopeSheet(source) {
  if (!source.dope_sheet.path.startsWith("media-production/")) throw new Error("source manifest dope sheet must be under media-production");
  return { path: source.dope_sheet.path.slice("media-production/".length), sha256: source.dope_sheet.sha256 };
}
function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

const sourceManifestPath = argument("--source-manifest");
if (!sourceManifestPath) { console.error("--source-manifest is required"); process.exit(2); }
const [source, registry, fixtureText] = await Promise.all([json(sourceManifestPath), json(registryPath), readFile(absolute(fixturePath), "utf8")]);
const contract = registry.contracts.find((candidate) => candidate.cue_id === source.cue_id);
if (!contract) throw new Error(`source cue ${source.cue_id} is not registered`);
const dopeBytes = await readFile(absolute(source.dope_sheet.path));
if (sha256(dopeBytes) !== source.dope_sheet.sha256) throw new Error("source manifest has a stale dope-sheet hash");
const dope = JSON.parse(dopeBytes);
const rendererBytes = await readFile(absolute(source.renderer.path));
if (sha256(rendererBytes) !== source.renderer.sha256) throw new Error("source manifest has a stale renderer hash");
if (source.production_method !== "authored_cut_paper" || source.automated_interpolation !== false || source.external_pixel_sources.length !== 0) throw new Error("source must be original authored cut paper with no interpolation or external pixels");
if (dope.production_status !== "ACCEPTED") throw new Error("capture packet is not accepted");
for (const field of ["contract_id", "cue_id", "event_type", "actor", "frame_count", "fps"]) if (dope[field] !== contract[field]) throw new Error(`${field} differs between contract and capture packet`);
if (JSON.stringify(dope.safe_cuts) !== JSON.stringify(contract.safe_cuts)) throw new Error("safe cuts differ between contract and capture packet");
if (source.frame_count !== contract.frame_count || source.fps !== contract.fps || source.frames.length !== contract.frame_count) throw new Error("source timing differs from contract");
for (const [index, frame] of source.frames.entries()) {
  if (frame.frame !== index) throw new Error("source frames are not contiguous");
  const bytes = await readFile(absolute(frame.path));
  if (sha256(bytes) !== frame.sha256 || bytes.byteLength !== frame.byte_count) throw new Error(`source frame ${index} differs from manifest`);
}
const eventPattern = new RegExp(`"event_id":\\s*"([^"]+)"\\s*,\\s*\\n\\s*"event_type":\\s*"${escapeRegExp(contract.event_type)}"`);
const eventMatch = fixtureText.match(eventPattern);
if (!eventMatch) throw new Error(`sealed ${contract.event_type} evidence event is absent`);

const atlasInput = {
  schema: "living_ancestral_forge_atlas_input/v1", contract_id: contract.contract_id, cue_map_version: contract.cue_map_version,
  cue_id: contract.cue_id, event_type: contract.event_type, actor: contract.actor, states: contract.states,
  frame_count: contract.frame_count, fps: contract.fps, safe_cuts: contract.safe_cuts,
  dope_sheet: receiptDopeSheet(source), capture: contract.capture,
  source_frames: source.frames.map(({ frame, path, sha256: digest }) => ({ frame, path, sha256: digest })),
};

if (process.argv.includes("--check")) { console.log(`${source.cue_id} custody ready; ${source.frames.length} source frames; accepted packet; sealed ${contract.event_type} evidence`); process.exit(0); }
const atlasInputOutput = argument("--write-atlas-input");
if (atlasInputOutput) { await mkdir(dirname(absolute(atlasInputOutput)), { recursive: true }); await writeFile(absolute(atlasInputOutput), `${JSON.stringify(atlasInput, null, 2)}\n`); console.log(atlasInputOutput); process.exit(0); }
const atlasBuildPath = argument("--seal");
const receiptOutput = argument("--output");
if (!atlasBuildPath || !receiptOutput) { console.error("use --check, --write-atlas-input <path>, or --seal <build.json> --output <receipt.json>"); process.exit(2); }
const build = await json(atlasBuildPath);
if (build.cue_id !== contract.cue_id || build.frame_count !== contract.frame_count || !Array.isArray(build.exports) || build.exports.length !== 5) throw new Error("atlas build identity, timing, or export count differs from source contract");
for (const asset of build.exports) {
  const bytes = await readFile(absolute(`web/public/${asset.path}`));
  if (sha256(bytes) !== asset.sha256 || bytes.byteLength !== asset.byte_count) throw new Error(`runtime export ${asset.path} differs from its build record`);
}
if (!source.license?.asset || !source.license?.holder || !source.license?.terms) throw new Error("source manifest must declare original-asset license custody");
const receipt = {
  schema: "living_ancestral_forge_asset_receipt/v1", contract_id: contract.contract_id, cue_map_version: contract.cue_map_version,
  cue_id: contract.cue_id, event_type: contract.event_type, actor: contract.actor, states: contract.states,
  frame_count: contract.frame_count, fps: contract.fps, safe_cuts: contract.safe_cuts,
  dope_sheet: receiptDopeSheet(source), capture: contract.capture,
  source_frames: source.frames.map(({ frame, path, sha256: digest }) => ({ frame, path, sha256: digest })),
  exports: build.exports, licenses: [source.license],
  evidence_mapping: { event_ids: [eventMatch[1]], evidence_refs: contract.evidence_mapping.evidence_refs },
};
await mkdir(dirname(absolute(receiptOutput)), { recursive: true });
await writeFile(absolute(receiptOutput), `${JSON.stringify(receipt, null, 2)}\n`);
console.log(JSON.stringify({ receipt: receiptOutput, sha256: sha256(await readFile(absolute(receiptOutput))), exports: receipt.exports.length }, null, 2));
