import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import {
  validateReceiptPacketBinding,
  validateSourceFrameCustody,
} from "./media_provenance.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}

async function json(path) {
  return JSON.parse(await readFile(resolve(root, path), "utf8"));
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function withinRoot(path) {
  const absolute = resolve(root, path);
  if (absolute !== root && !absolute.startsWith(`${root}${sep}`)) throw new Error(`path escapes repository: ${path}`);
  return absolute;
}

function publicPath(path) {
  const publicRoot = resolve(root, "web/public");
  const absolute = withinRoot(path);
  if (absolute !== publicRoot && !absolute.startsWith(`${publicRoot}${sep}`)) {
    throw new Error(`runtime output must stay under web/public: ${path}`);
  }
  return absolute;
}

function publicRelative(path) {
  return relative(resolve(root, "web/public"), path).split(sep).join("/");
}

function gridFor(frameCount, width, height) {
  let best = null;
  for (let columns = 1; columns <= frameCount; columns += 1) {
    const rows = Math.ceil(frameCount / columns);
    const span = Math.max(columns * width, rows * height);
    if (!best || span < best.span) best = { columns, rows, span };
  }
  return best;
}

function runtimeGeometry(frameCount, width, height) {
  const MAX_WEBP_DIMENSION = 16383;
  const MAX_DECODED_PIXELS = 24_000_000;
  const { columns, rows } = gridFor(frameCount, width, height);
  const cells = columns * rows;
  const scale = Math.min(
    1,
    Math.sqrt(MAX_DECODED_PIXELS / (cells * width * height)),
    MAX_WEBP_DIMENSION / (columns * width),
    MAX_WEBP_DIMENSION / (rows * height),
  );
  const frameWidth = Math.max(1, Math.floor(width * scale));
  const frameHeight = Math.max(1, Math.floor(height * scale));
  return { columns, rows, frameWidth, frameHeight, decodedPixels: columns * rows * frameWidth * frameHeight };
}

const registry = await json("media-production/contracts/initial-cues.json");

if (process.argv.includes("--check")) {
  if (registry.contracts.length !== 12) throw new Error("atlas builder requires all twelve motion contracts");
  console.log(`atlas builder ready; sharp ${sharp.versions.sharp}; 12 cue contracts loaded`);
  process.exit(0);
}

const receiptPath = argument("--receipt");
if (!receiptPath) {
  console.error("usage: node scripts/build_frame_atlases.mjs --receipt media-production/receipts/<cue>.json [--output web/public/media/<cue>]");
  process.exit(2);
}

const receipt = await json(receiptPath);
const contract = registry.contracts.find((candidate) => candidate.cue_id === receipt.cue_id);
if (!contract) throw new Error(`receipt cue ${receipt.cue_id} is not registered`);
if (receipt.contract_id !== contract.contract_id || receipt.event_type !== contract.event_type || receipt.actor !== contract.actor) {
  throw new Error("receipt identity does not match its registered cue contract");
}
if (receipt.frame_count !== contract.frame_count || receipt.fps !== contract.fps
  || JSON.stringify(receipt.states) !== JSON.stringify(contract.states)
  || JSON.stringify(receipt.safe_cuts) !== JSON.stringify(contract.safe_cuts)) {
  throw new Error("receipt timing, states, or safe cuts do not match the registered cue contract");
}
if (receipt.capture?.method !== "photographed_practical" && receipt.capture?.method !== "authored_cut_paper") {
  throw new Error("atlas builder refuses generated, interpolated, filter, or morph production");
}
if (contract.purpose === "flora_portable_gift") {
  const artwork = await json("media-production/contracts/artwork-source-manifest.json").catch((error) => {
    if (error?.code === "ENOENT") throw new Error("flora capture is blocked until the approved artwork source manifest exists");
    throw error;
  });
  if (artwork.approval?.status !== "APPROVED") throw new Error("flora artwork source manifest is not approved");
  for (const artworkSource of artwork.sources ?? []) {
    const bytes = await readFile(withinRoot(artworkSource.path));
    if (sha256(bytes) !== artworkSource.sha256) throw new Error(`${artworkSource.path} hash does not match the artwork approval manifest`);
  }
}
if (!Array.isArray(receipt.source_frames) || receipt.source_frames.length !== receipt.frame_count) {
  throw new Error("atlas assembly requires one hashed source image for every declared frame");
}
const orderedSourceFrames = [...receipt.source_frames].sort((left, right) => left.frame - right.frame);
if (orderedSourceFrames.some((frame, index) => frame.frame !== index)) {
  throw new Error("atlas assembly requires unique source frames numbered from zero through frame_count - 1");
}
const dopeSheetBytes = await readFile(withinRoot(`media-production/${receipt.dope_sheet.path}`));
if (sha256(dopeSheetBytes) !== receipt.dope_sheet.sha256) throw new Error("dope-sheet hash does not match its receipt");
const dopeSheet = JSON.parse(dopeSheetBytes.toString("utf8"));
const packetBindingErrors = validateReceiptPacketBinding(receipt, [{
  path: receipt.dope_sheet.path,
  sha256: sha256(dopeSheetBytes),
  sheet: dopeSheet,
}], { requireAccepted: false });
if (packetBindingErrors.length) throw new Error(`capture packet rejected: ${packetBindingErrors.join("; ")}`);
const custodyErrors = await validateSourceFrameCustody({
  root,
  declaredDirectory: dopeSheet.source_frame_directory,
  sourceFrames: receipt.source_frames ?? [],
});
if (custodyErrors.length) throw new Error(`source-frame custody rejected: ${custodyErrors.join("; ")}`);

const source = [];
for (const frame of orderedSourceFrames) {
  const path = withinRoot(frame.path);
  const bytes = await readFile(path);
  if (sha256(bytes) !== frame.sha256) throw new Error(`${frame.path} hash does not match its receipt`);
  const image = sharp(bytes);
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height) throw new Error(`${frame.path} has no readable dimensions`);
  source.push({ ...frame, path, bytes, width: metadata.width, height: metadata.height });
}
const width = source[0].width;
const height = source[0].height;
if (source.some((frame) => frame.width !== width || frame.height !== height)) {
  throw new Error("all atlas source frames must have identical dimensions");
}

const { columns, rows, frameWidth, frameHeight, decodedPixels } = runtimeGeometry(source.length, width, height);
const runtimeSource = await Promise.all(source.map(async (frame) => ({
  ...frame,
  bytes: frameWidth === width && frameHeight === height
    ? frame.bytes
    : await sharp(frame.bytes).resize(frameWidth, frameHeight, { fit: "fill" }).png().toBuffer(),
})));
const outputRelative = argument("--output") ?? `web/public/media/${receipt.cue_id}`;
const output = publicPath(outputRelative);
await mkdir(dirname(output), { recursive: true });
try {
  await stat(output);
  throw new Error(`runtime output already exists; choose a new versioned path instead of overwriting ${outputRelative}`);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const staging = await mkdtemp(resolve(dirname(output), `.${basename(output)}-`));
let published = false;
try {
  const atlasPath = resolve(staging, "atlas.webp");
  await sharp({ create: { width: frameWidth * columns, height: frameHeight * rows, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(runtimeSource.map((frame, index) => ({ input: frame.bytes, left: (index % columns) * frameWidth, top: Math.floor(index / columns) * frameHeight })))
    .webp({ quality: 88, effort: 6 })
    .toFile(atlasPath);

  const sortedCuts = [...receipt.safe_cuts].sort((left, right) => left.frame - right.frame);
  const reducedCuts = [sortedCuts[0], sortedCuts.find((cut) => cut.state_id === receipt.states.irreversible), sortedCuts.at(-1)]
    .filter((cut, index, cuts) => cut && cuts.findIndex((candidate) => candidate.frame === cut.frame) === index);
  if (reducedCuts.length !== 3) throw new Error("beginning, irreversible, and end states must resolve to three distinct reduced-motion stills");
  const reducedFiles = [];
  for (const cut of reducedCuts) {
    const frame = runtimeSource.find((candidate) => candidate.frame === cut.frame);
    if (!frame) throw new Error(`safe cut ${cut.cut_id} has no exact source frame`);
    const filename = `still-${cut.cut_id}.webp`;
    await sharp(frame.bytes).webp({ quality: 90, effort: 6 }).toFile(resolve(staging, filename));
    const bytes = await readFile(resolve(staging, filename));
    reducedFiles.push({ filename, bytes, cut });
  }
  const posterFilename = "poster.webp";
  const beginningFrame = runtimeSource.find((candidate) => candidate.frame === reducedCuts[0].frame);
  if (!beginningFrame) throw new Error("beginning safe cut has no exact source frame for the poster");
  await sharp(beginningFrame.bytes).webp({ quality: 90, effort: 6 }).toFile(resolve(staging, posterFilename));
  const posterBytes = await readFile(resolve(staging, posterFilename));
  const atlasBytes = await readFile(atlasPath);
  if (atlasBytes.byteLength > 8 * 1024 * 1024) throw new Error("atlas exceeds the 8 MB per-variant limit");

  await rename(staging, output);
  published = true;
  const publicDirectory = publicRelative(output);
  const reducedStills = reducedFiles.map(({ filename }) => `${publicDirectory}/${filename}`);
  const poster = `${publicDirectory}/${posterFilename}`;
  const exports = [{
    kind: "motion",
    path: `${publicDirectory}/${basename(atlasPath)}`,
    sha256: sha256(atlasBytes),
    width: frameWidth * columns,
    height: frameHeight * rows,
    byte_count: atlasBytes.byteLength,
    codec: "webp-atlas",
    represented_states: [receipt.states.beginning, receipt.states.irreversible, receipt.states.end],
  }, {
    kind: "poster",
    path: poster,
    sha256: sha256(posterBytes),
    width: frameWidth,
    height: frameHeight,
    byte_count: posterBytes.byteLength,
    codec: "webp",
    represented_states: [receipt.states.beginning],
  }, ...reducedFiles.map(({ filename, bytes, cut }) => ({
    kind: "reduced_still",
    path: `${publicDirectory}/${filename}`,
    sha256: sha256(bytes),
    width: frameWidth,
    height: frameHeight,
    byte_count: bytes.byteLength,
    codec: "webp",
    represented_states: [cut.state_id],
  }))];
  const buildRecord = {
    cue_id: receipt.cue_id,
    frame_count: source.length,
    variant: {
      path: `${publicDirectory}/${basename(atlasPath)}`,
      codec: "webp-atlas",
      sha256: sha256(atlasBytes),
      byte_count: atlasBytes.byteLength,
      frame_width: frameWidth,
      frame_height: frameHeight,
      columns,
      rows,
      decoded_pixels: decodedPixels,
    },
    poster,
    reduced_stills: reducedStills,
    exports,
  };
  const manifestOutput = argument("--manifest-output");
  if (manifestOutput) {
    const manifestPath = withinRoot(manifestOutput);
    await mkdir(dirname(manifestPath), { recursive: true });
    await writeFile(manifestPath, `${JSON.stringify(buildRecord, null, 2)}\n`);
  }
  console.log(JSON.stringify(buildRecord, null, 2));
} finally {
  if (!published) await rm(staging, { recursive: true, force: true });
}
