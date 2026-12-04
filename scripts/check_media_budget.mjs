import { readFile, stat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

import { runtimeAssetPaths } from "./runtime_media.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");
const manifestPath = resolve(root, "web/public/media/runtime-manifest.json");
const launch = process.argv.includes("--launch");
const MAX_VARIANT_BYTES = 8 * 1024 * 1024;
const MAX_INITIAL_BYTES = 12 * 1024 * 1024;
const MAX_VARIANT_PIXELS = 24_000_000;
const MAX_INITIAL_PIXELS = 32_000_000;

function assetPath(path) {
  const absolute = resolve(root, "web/public", path);
  const publicRoot = resolve(root, "web/public");
  if (!absolute.startsWith(`${publicRoot}${sep}`)) throw new Error(`media path escapes web/public: ${path}`);
  return absolute;
}

let manifest;
try {
  manifest = JSON.parse(await readFile(manifestPath, "utf8"));
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
  if (launch) throw new Error("launch media budget rejected: runtime manifest is absent");
  console.log("media budget contract ready; no launch assets present");
  process.exit(0);
}

if (!Array.isArray(manifest.assets)) throw new Error("runtime media manifest assets must be an array");
if (manifest.schema !== "living_ancestral_forge_runtime_media/v1") throw new Error("runtime media manifest schema mismatch");
if (launch && manifest.assets.length !== 12) throw new Error("launch runtime manifest must contain all 12 cues");
const cueIds = manifest.assets.map((entry) => entry.cue_id);
if (new Set(cueIds).size !== cueIds.length) throw new Error("runtime cue IDs must be unique");
if (!Array.isArray(manifest.initial_preloads) || manifest.initial_preloads.length > 2
  || new Set(manifest.initial_preloads).size !== manifest.initial_preloads.length
  || manifest.initial_preloads.some((cueId) => !cueIds.includes(cueId))) {
  throw new Error("runtime manifest may preload only the current and next cue");
}
const initialPaths = new Set();
const decodedPixels = new Map();
for (const entry of manifest.assets) {
  if (entry.loading !== "lazy") throw new Error(`${entry.cue_id} must be lazy loaded`);
  if (!Array.isArray(entry.variants) || entry.variants.length < 1) throw new Error(`${entry.cue_id} needs at least one runtime variant`);
  for (const variant of entry.variants) {
    if (variant?.codec === "webp-atlas") {
      const pixels = variant.columns * variant.rows * variant.frame_width * variant.frame_height;
      if (!Number.isFinite(pixels) || pixels <= 0 || pixels > MAX_VARIANT_PIXELS) {
        throw new Error(`${entry.cue_id} atlas exceeds the ${MAX_VARIANT_PIXELS}-pixel decoded limit`);
      }
      decodedPixels.set(variant.path, pixels);
    }
  }
  if (!entry.poster || !Array.isArray(entry.reduced_stills) || entry.reduced_stills.length < 3) {
    throw new Error(`${entry.cue_id} needs a poster and three reduced-motion stills`);
  }
  const paths = runtimeAssetPaths(entry);
  if (new Set(paths).size !== paths.length) throw new Error(`${entry.cue_id} repeats a runtime path`);
  for (const path of paths) {
    const absolute = assetPath(path);
    const info = await stat(absolute);
    if (info.size > MAX_VARIANT_BYTES) throw new Error(`${path} exceeds the 8 MB per-variant limit`);
    if (/\.(?:webp|png)$/i.test(path)) {
      const metadata = await sharp(absolute).metadata();
      const pixels = (metadata.width ?? 0) * (metadata.height ?? 0);
      if (pixels <= 0 || pixels > MAX_VARIANT_PIXELS) throw new Error(`${path} exceeds the ${MAX_VARIANT_PIXELS}-pixel decoded limit`);
      decodedPixels.set(path, pixels);
    }
    if (manifest.initial_preloads.includes(entry.cue_id)) initialPaths.add(path);
  }
}
let initialBytes = 0;
for (const path of initialPaths) initialBytes += (await stat(assetPath(path))).size;
if (initialBytes > MAX_INITIAL_BYTES) throw new Error(`initial media transfer ${initialBytes} exceeds ${MAX_INITIAL_BYTES}`);
const initialPixels = [...initialPaths].reduce((total, path) => total + (decodedPixels.get(path) ?? 0), 0);
if (initialPixels > MAX_INITIAL_PIXELS) throw new Error(`initial decoded atlas pixels ${initialPixels} exceed ${MAX_INITIAL_PIXELS}`);
console.log(`media budget valid; ${manifest.assets.length} cues; ${initialBytes} initial bytes; ${initialPixels} initial decoded pixels`);
