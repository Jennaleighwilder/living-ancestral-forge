import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, seed, roots, head, ears, wings, eyes, tail, body) => ({
  frame, seed, roots, head, ears, wings, eyes, tail, body,
});

// Every row is an authored replacement pose. No value is interpolated between rows.
export const CABINET_FRAME_POSES = [
  pose(0, 0, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(1, 0, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(2, 0, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(3, 0, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(4, 0, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(5, 0, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(6, 1, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(7, 2, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(8, 3, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(9, 4, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(10, 5, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(11, 5, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(12, 6, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(13, 7, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(14, 8, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(15, 9, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(16, 10, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(17, 10, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(18, 10, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(19, 10, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(20, 10, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(21, 10, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(22, 10, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(23, 10, 0, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(24, 10, 1, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(25, 10, 2, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(26, 10, 3, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(27, 10, 4, 0, [0, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(28, 10, 4, 0, [1, 0], [0, 0, 0, 0], 0, 0, 0),
  pose(29, 10, 4, 0, [1, 1], [0, 0, 0, 0], 0, 0, 0),
  pose(30, 10, 4, 1, [1, 1], [0, 0, 0, 0], 0, 0, 1),
  pose(31, 10, 4, 2, [2, 2], [0, 0, 0, 0], 0, 0, 2),
  pose(32, 10, 4, 2, [2, 2], [0, 1, 0, 1], 0, 0, 2),
  pose(33, 10, 4, 2, [2, 2], [0, 2, 0, 2], 0, 0, 2),
  pose(34, 10, 4, 2, [2, 2], [0, 3, 0, 3], 0, 0, 2),
  pose(35, 10, 4, 2, [2, 2], [0, 4, 0, 4], 0, 0, 2),
  pose(36, 10, 4, 2, [2, 2], [1, 4, 1, 4], 0, 0, 2),
  pose(37, 10, 4, 2, [2, 2], [2, 4, 2, 4], 0, 0, 2),
  pose(38, 10, 4, 2, [2, 2], [3, 4, 3, 4], 0, 0, 2),
  pose(39, 10, 4, 2, [2, 2], [4, 4, 4, 4], 0, 0, 3),
  pose(40, 10, 4, 2, [2, 2], [4, 4, 4, 4], 1, 0, 3),
  pose(41, 10, 4, 2, [2, 2], [4, 4, 4, 4], 2, 0, 3),
  pose(42, 10, 4, 2, [2, 2], [4, 4, 4, 4], 3, 0, 3),
  pose(43, 10, 4, 2, [2, 2], [4, 4, 4, 4], 3, 1, 3),
  pose(44, 10, 4, 2, [2, 2], [4, 4, 4, 4], 3, 2, 4),
  pose(45, 10, 4, 2, [2, 2], [4, 4, 4, 4], 3, 2, 4),
  pose(46, 10, 4, 2, [2, 2], [4, 4, 4, 4], 3, 2, 4),
  pose(47, 10, 4, 2, [2, 2], [4, 4, 4, 4], 3, 2, 4),
];

const SEED_SEGMENTS = [
  "M -45 -18 C -34 -32 -9 -31 -6 -16",
  "M -6 -16 C -4 -4 -22 1 -35 1",
  "M -35 1 C -17 1 -3 8 -7 22",
  "M -7 22 C -12 37 -37 36 -47 24",
  "M -41 2 L -18 2",
  "M 18 -18 C 29 -32 54 -31 57 -16",
  "M 57 -16 C 59 -4 41 1 28 1",
  "M 28 1 C 46 1 60 8 56 22",
  "M 56 22 C 51 37 26 36 16 24",
  "M 22 2 L 45 2",
];

const ROOT_PATHS = [
  "M 575 612 C 542 580 520 552 507 518 C 490 476 466 458 435 442",
  "M 575 612 C 606 582 632 548 644 506 C 656 467 680 447 714 430",
  "M 575 612 C 524 620 470 632 421 659 C 382 681 350 684 309 676",
  "M 575 612 C 624 620 682 635 731 662 C 770 683 812 686 850 674",
];

const WING_ANGLES = {
  leftUpper: [24, 9, -7, -23, -39],
  leftLower: [-15, -29, -43, -57, -72],
  rightUpper: [-24, -9, 7, 23, 39],
  rightLower: [15, 29, 43, 57, 72],
};

function worldState(frame) {
  if (frame < 23) return "CABINET_ASLEEP";
  if (frame < 47) return "SEED_ETCHED";
  return "CABINET_AWAKE";
}

function paperWing(side, tier, stage) {
  const left = side === "left";
  const upper = tier === "upper";
  const angle = WING_ANGLES[`${side}${upper ? "Upper" : "Lower"}`][stage];
  const path = upper
    ? (left
      ? "M -28 -12 C -88 -122 -210 -170 -254 -86 C -206 -28 -114 -2 -28 8 Z"
      : "M 28 -12 C 88 -122 210 -170 254 -86 C 206 -28 114 -2 28 8 Z")
    : (left
      ? "M -24 8 C -110 18 -214 86 -198 158 C -118 154 -47 87 -18 24 Z"
      : "M 24 8 C 110 18 214 86 198 158 C 118 154 47 87 18 24 Z");
  const veins = left
    ? "M -35 0 C -95 -36 -151 -68 -222 -92 M -55 14 C -111 38 -151 77 -184 126 M -74 -14 L -128 -108"
    : "M 35 0 C 95 -36 151 -68 222 -92 M 55 14 C 111 38 151 77 184 126 M 74 -14 L 128 -108";
  return `<g transform="rotate(${angle})" filter="url(#paperShadow)">
    <path data-wing="${side}-${tier}" d="${path}" fill="url(#vellum)" stroke="#3a312b" stroke-width="4"/>
    <path d="${veins}" fill="none" stroke="#514942" stroke-width="3" opacity="0.72"/>
  </g>`;
}

function ear(side, stage) {
  const left = side === "left";
  const x = left ? -38 : 38;
  const rotation = left ? [-42, -25, -12][stage] : [42, 27, 14][stage];
  const path = left
    ? "M -2 0 C -44 -60 -58 -128 -26 -166 C 12 -126 17 -58 8 0 Z"
    : "M 2 0 C 44 -60 58 -128 26 -166 C -12 -126 -17 -58 -8 0 Z";
  return `<g transform="translate(${x} -72) rotate(${rotation})" filter="url(#smallShadow)">
    <path data-ear="${side}" d="${path}" fill="#e8dfce" stroke="#62584d" stroke-width="4"/>
    <path d="M 0 -12 C ${left ? -18 : 18} -62 ${left ? -26 : 26} -112 ${left ? -18 : 18} -142" fill="none" stroke="#b89c7d" stroke-width="3" opacity="0.65"/>
  </g>`;
}

function eye(index, lit) {
  const positions = [[-27, -36], [27, -36], [0, -67]];
  const [x, y] = positions[index];
  const active = index < lit;
  return `<circle data-eye="${active ? "lit" : "dark"}" cx="${x}" cy="${y}" r="10" fill="${active ? "#ffd86b" : "#514633"}" stroke="#2b241b" stroke-width="4" filter="${active ? "url(#goldGlow)" : "url(#smallShadow)"}"/>`;
}

export function renderCabinetFrameSvg(frame) {
  const current = CABINET_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored cabinet frame ${frame}`);
  const bodyOffsets = [[0, 30, -10], [0, 23, -7], [0, 15, -4], [0, 7, -2], [0, 0, 0]];
  const [bodyX, bodyY, bodyRotation] = bodyOffsets[current.body];
  const seedGlow = current.seed === 10 ? Math.min(0.35 + Math.max(0, frame - 17) * 0.07, 0.86) : 0.18;
  const rootMarkup = ROOT_PATHS.slice(0, current.roots).map((path, index) => (
    `<path d="${path}" fill="none" stroke="#e6b84e" stroke-width="${7 - index}" stroke-linecap="round" opacity="${0.55 + index * 0.1}" filter="url(#goldGlow)"/>`
  )).join("");
  const seedMarkup = SEED_SEGMENTS.slice(0, current.seed).map((path, index) => (
    `<path data-seed-segment="${index}" d="${path}" fill="none" stroke="#ffd66b" stroke-width="8" stroke-linecap="round" filter="url(#goldGlow)"/>`
  )).join("");
  const seedLabel = current.seed === 10 ? " aria-label=\"seed 33 fully etched\"" : "";
  const headLift = [18, 8, 0][current.head];
  const tailLift = [0, -10, -24][current.tail];
  const world = worldState(frame);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${world}" aria-label="Authored cut-paper cabinet frame ${frame + 1} of 48">
  <defs>
    <linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#06100f"/><stop offset="1" stop-color="#101b14"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#3f2c1d"/><stop offset="0.45" stop-color="#1d1712"/><stop offset="1" stop-color="#5a3b20"/></linearGradient>
    <linearGradient id="vellum" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f4ead4" stop-opacity="0.94"/><stop offset="1" stop-color="#cbbca2" stop-opacity="0.78"/></linearGradient>
    <radialGradient id="amber" cx="50%" cy="50%" r="65%"><stop stop-color="#ffdf74" stop-opacity="${seedGlow}"/><stop offset="0.5" stop-color="#9e5b17" stop-opacity="0.32"/><stop offset="1" stop-color="#100c08" stop-opacity="0"/></radialGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="8" stdDeviation="7" flood-color="#000" flood-opacity="0.55"/></filter>
    <filter id="smallShadow"><feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#000" flood-opacity="0.48"/></filter>
    <filter id="goldGlow"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="paperGrain"><feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="2" seed="33" result="noise"/><feColorMatrix in="noise" values="0 0 0 0 0.45 0 0 0 0 0.38 0 0 0 0 0.25 0 0 0 .14 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#night)"/>
  <circle cx="576" cy="358" r="340" fill="url(#amber)"/>
  <path d="M 155 720 L 155 257 C 155 87 318 30 576 30 C 834 30 997 87 997 257 L 997 720 Z" fill="url(#wood)" stroke="#8b6632" stroke-width="12" filter="url(#paperShadow)"/>
  <path d="M 237 676 L 237 275 C 237 145 362 91 576 91 C 790 91 915 145 915 275 L 915 676 Z" fill="#07100e" stroke="#a47b3d" stroke-width="8"/>
  <path d="M 198 704 L 198 262 C 198 172 260 107 360 77 L 389 704 Z" fill="#2c2117" stroke="#76542b" stroke-width="8"/>
  <path d="M 954 704 L 954 262 C 954 172 892 107 792 77 L 763 704 Z" fill="#2c2117" stroke="#76542b" stroke-width="8"/>
  <path d="M 225 640 C 270 560 297 472 321 368 C 337 300 356 231 383 169 M 927 640 C 882 560 855 472 831 368 C 815 300 796 231 769 169" fill="none" stroke="#92703a" stroke-width="9" opacity="0.8"/>
  <path d="M 257 585 C 301 536 326 485 333 426 M 895 585 C 851 536 826 485 819 426" fill="none" stroke="#b28a43" stroke-width="5" opacity="0.65"/>
  ${rootMarkup}
  <g transform="translate(576 540)" filter="url(#paperShadow)">
    <path d="M -158 25 C -122 -40 122 -40 158 25 L 135 86 L -135 86 Z" fill="#362517" stroke="#b8863d" stroke-width="8"/>
    <ellipse cx="0" cy="20" rx="125" ry="56" fill="#3b2412" stroke="#d4a750" stroke-width="6"/>
    <ellipse cx="0" cy="20" rx="104" ry="42" fill="#120d08"/>
    <g${seedLabel} transform="translate(0 27)">${seedMarkup}</g>
  </g>
  <g transform="translate(${576 + bodyX} ${430 + bodyY}) rotate(${bodyRotation})" filter="url(#paperGrain)">
    <path d="M 26 55 C 102 64 142 94 ${173 + current.tail * 13} ${74 + tailLift}" fill="none" stroke="#d7cbb5" stroke-width="10" stroke-linecap="round"/>
    <circle data-tail-pearl="one" cx="${173 + current.tail * 13}" cy="${74 + tailLift}" r="11" fill="#f5ead5" stroke="#8f795c" stroke-width="4" filter="url(#smallShadow)"/>
    ${paperWing("left", "upper", current.wings[0])}
    ${paperWing("left", "lower", current.wings[1])}
    ${paperWing("right", "upper", current.wings[2])}
    ${paperWing("right", "lower", current.wings[3])}
    <ellipse cx="0" cy="42" rx="72" ry="102" fill="#e8dfcf" stroke="#5f5549" stroke-width="5" filter="url(#paperShadow)"/>
    <path d="M -43 84 C -78 124 -78 169 -54 192" fill="none" stroke="#ddd2bf" stroke-width="20" stroke-linecap="round"/>
    <path d="M 43 84 C 78 124 78 169 54 192" fill="none" stroke="#ddd2bf" stroke-width="20" stroke-linecap="round"/>
    <path d="M -43 118 C -92 137 -106 165 -112 191" fill="none" stroke="#e4dac7" stroke-width="16" stroke-linecap="round"/>
    <path d="M 43 118 C 92 137 106 165 112 191" fill="none" stroke="#e4dac7" stroke-width="16" stroke-linecap="round"/>
    <g transform="translate(0 ${headLift})">
      ${ear("left", current.ears[0])}
      ${ear("right", current.ears[1])}
      <path d="M -76 -50 C -73 -117 73 -117 76 -50 C 72 12 42 35 0 39 C -42 35 -72 12 -76 -50 Z" fill="#eee5d4" stroke="#62574b" stroke-width="5" filter="url(#paperShadow)"/>
      ${eye(0, current.eyes)}${eye(1, current.eyes)}${eye(2, current.eyes)}
      <path d="M -14 -5 Q 0 5 14 -5" fill="none" stroke="#8b7563" stroke-width="4" stroke-linecap="round"/>
    </g>
  </g>
  <rect x="172" y="706" width="808" height="28" rx="8" fill="#120e0b" stroke="#8b6632" stroke-width="6"/>
  <circle cx="86" cy="690" r="3" fill="#d5ad56"/><circle cx="1042" cy="660" r="3" fill="#d5ad56"/><circle cx="997" cy="116" r="2" fill="#d5ad56"/>
</svg>`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function sealSourceManifest(cueDirectory) {
  const frames = [];
  for (const authoredPose of CABINET_FRAME_POSES) {
    const filename = `frame-${String(authoredPose.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({
      frame: authoredPose.frame,
      path: `media/stop-motion/production/cabinet-wakes/frames/${filename}`,
      sha256: sha256(bytes),
      byte_count: bytes.byteLength,
    });
  }
  const [contactSheet, scriptBytes, dopeSheetBytes] = await Promise.all([
    readFile(resolve(cueDirectory, "contact-sheet.png")),
    readFile(scriptPath),
    readFile(resolve(root, "media-production/dope-sheets/cabinet-wakes.json")),
  ]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1",
    cue_id: "cabinet-wakes",
    production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 48 explicit replacement-pose rows rendered locally",
    external_pixel_sources: [],
    automated_interpolation: false,
    dimensions: { width: 1152, height: 768 },
    frame_count: 48,
    fps: 12,
    renderer: { path: "scripts/build_cabinet_cut_paper_frames.mjs", sha256: sha256(scriptBytes) },
    dope_sheet: { path: "media-production/dope-sheets/cabinet-wakes.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/cabinet-wakes/contact-sheet.png", sha256: sha256(contactSheet) },
    frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/cabinet-wakes");
  try {
    await stat(cueDirectory);
    throw new Error("cabinet-wakes production directory already exists; refuse to overwrite authored source frames");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await mkdir(dirname(cueDirectory), { recursive: true });
  const staging = await mkdtemp(resolve(dirname(cueDirectory), `.${basename(cueDirectory)}-`));
  let published = false;
  try {
    const frameDirectory = resolve(staging, "frames");
    await mkdir(frameDirectory, { recursive: true });
    const thumbnails = [];
    for (const authoredPose of CABINET_FRAME_POSES) {
      const filename = `frame-${String(authoredPose.frame).padStart(4, "0")}.png`;
      const svg = Buffer.from(renderCabinetFrameSvg(authoredPose.frame));
      const bytes = await sharp(svg).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({
      create: { width: 192 * 12, height: 128 * 4, channels: 4, background: "#06100f" },
    }).composite(thumbnails.map((input, index) => ({
      input,
      left: (index % 12) * 192,
      top: Math.floor(index / 12) * 128,
    }))).png({ compressionLevel: 9 }).toBuffer();
    await writeFile(resolve(staging, "contact-sheet.png"), contactSheet, { flag: "wx" });
    const manifest = await sealSourceManifest(staging);
    await rename(staging, cueDirectory);
    published = true;
    console.log(JSON.stringify(manifest, null, 2));
  } finally {
    if (!published) await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--check")) {
    if (CABINET_FRAME_POSES.length !== 48 || CABINET_FRAME_POSES.some((entry, index) => entry.frame !== index)) {
      throw new Error("cabinet authored poses must cover frames 0 through 47 exactly once");
    }
    console.log("cabinet cut-paper renderer ready; 48 explicit replacement poses; no external pixel sources");
  } else if (process.argv.includes("--render")) {
    await renderProductionCue();
  } else if (process.argv.includes("--seal-manifest")) {
    const manifest = await sealSourceManifest(resolve(root, "media/stop-motion/production/cabinet-wakes"));
    console.log(JSON.stringify(manifest, null, 2));
  } else {
    console.error("usage: node scripts/build_cabinet_cut_paper_frames.mjs --check|--render|--seal-manifest");
    process.exitCode = 2;
  }
}
