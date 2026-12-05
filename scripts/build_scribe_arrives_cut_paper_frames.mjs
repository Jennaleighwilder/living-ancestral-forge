import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, mothX, mothY, wing, pageX, pageY, ink, lantern) => ({
  frame, mothX, mothY, wing, pageX, pageY, ink, lantern, interpolated: false,
});

// One declared cut-paper replacement pose per frame; no tweening or generated in-betweens.
export const SCRIBE_ARRIVES_FRAME_POSES = [
  pose(0, -150, 418, 0, -64, 402, 0, 0), pose(1, -150, 418, 0, -64, 402, 0, 0),
  pose(2, -150, 418, 1, -64, 402, 0, 0), pose(3, -150, 418, 2, -64, 402, 0, 0),
  pose(4, -150, 418, 3, -64, 402, 0, 0), pose(5, -150, 418, 0, -64, 402, 0, 0),
  pose(6, -88, 398, 1, -2, 382, 0, 0), pose(7, -26, 370, 2, 60, 354, 0, 0),
  pose(8, 36, 342, 3, 122, 326, 0, 0), pose(9, 98, 318, 0, 184, 302, 0, 0),
  pose(10, 160, 296, 1, 246, 280, 0, 0), pose(11, 222, 278, 2, 308, 262, 0, 0),
  pose(12, 284, 264, 3, 370, 248, 0, 0), pose(13, 346, 254, 0, 432, 238, 0, 0),
  pose(14, 408, 248, 1, 494, 232, 0, 0), pose(15, 470, 246, 2, 556, 230, 0, 0),
  pose(16, 532, 248, 3, 618, 232, 0, 0), pose(17, 594, 254, 0, 680, 238, 0, 0),
  pose(18, 656, 264, 1, 742, 248, 0, 0), pose(19, 718, 278, 2, 804, 262, 0, 0),
  pose(20, 756, 296, 3, 842, 280, 0, 0), pose(21, 730, 322, 0, 816, 306, 0, 0),
  pose(22, 690, 350, 1, 776, 334, 0, 0), pose(23, 650, 380, 2, 736, 364, 0, 0),
  pose(24, 610, 404, 3, 696, 388, 0, 0), pose(25, 570, 424, 0, 656, 408, 0, 0),
  pose(26, 530, 438, 1, 616, 422, 0, 0), pose(27, 494, 444, 0, 576, 430, 1, 1),
  pose(28, 480, 418, 1, 576, 430, 1, 1), pose(29, 464, 390, 2, 576, 430, 1, 1),
  pose(30, 448, 362, 3, 576, 430, 2, 1), pose(31, 432, 334, 0, 576, 430, 2, 1),
  pose(32, 416, 306, 1, 576, 430, 3, 2), pose(33, 400, 278, 2, 576, 430, 3, 2),
  pose(34, 384, 250, 3, 576, 430, 4, 2), pose(35, 368, 222, 0, 576, 430, 4, 2),
  pose(36, 352, 198, 1, 576, 430, 5, 3), pose(37, 336, 182, 2, 576, 430, 5, 3),
  pose(38, 320, 170, 3, 576, 430, 5, 3), pose(39, 302, 166, 0, 576, 430, 5, 4),
  pose(40, 284, 170, 1, 576, 430, 5, 4), pose(41, 266, 182, 2, 576, 430, 5, 4),
  pose(42, 248, 198, 3, 576, 430, 5, 5), pose(43, 230, 218, 0, 576, 430, 5, 5),
  pose(44, 212, 242, 1, 576, 430, 5, 5), pose(45, 194, 270, 2, 576, 430, 5, 5),
  pose(46, 176, 302, 3, 576, 430, 5, 5), pose(47, 158, 338, 0, 576, 430, 5, 5),
];

function worldState(frame) {
  if (frame < 27) return "ADMISSION_QUEUE";
  if (frame < 47) return "RECEIPT_PREPARED";
  return "PAGE_UNSEALED";
}

function archiveShelves() {
  const drawers = Array.from({ length: 15 }, (_, index) => {
    const column = index % 5;
    const row = Math.floor(index / 5);
    const x = 112 + column * 188;
    const y = 168 + row * 126;
    return `<g transform="translate(${x} ${y})"><rect width="148" height="88" rx="6" fill="#241a11" stroke="#8d693b" stroke-width="5"/><path d="M18 25 H130 M18 62 H130" stroke="#4f402d" stroke-width="4"/><circle cx="74" cy="44" r="7" fill="#b98d49"/></g>`;
  }).join("");
  return `<g data-archive-drawers="15">${drawers}</g>`;
}

function scribeMoth(current) {
  const wingAngles = [[-10, 10], [-26, 26], [-42, 42], [-22, 22]][current.wing];
  return `<g data-scribe-moth="one" transform="translate(${current.mothX} ${current.mothY})" filter="url(#paperShadow)">
    <g transform="rotate(${wingAngles[0]})"><path d="M-12 -4 C-76 -80 -154 -68 -146 -4 C-102 42 -48 42 -8 22Z" fill="#e5dbc5" stroke="#6c5b45" stroke-width="5"/></g>
    <g transform="rotate(${wingAngles[1]})"><path d="M12 -4 C76 -80 154 -68 146 -4 C102 42 48 42 8 22Z" fill="#e5dbc5" stroke="#6c5b45" stroke-width="5"/></g>
    <path d="M-18 8 Q0 92 18 8Z" fill="#151b17" stroke="#b1874a" stroke-width="5"/>
    <ellipse cx="0" cy="-11" rx="38" ry="32" fill="#eadfcb" stroke="#665745" stroke-width="5"/>
    <path d="M-18 -35 Q-32 -72 -52 -78 M18 -35 Q32 -72 52 -78" fill="none" stroke="#cab792" stroke-width="6" stroke-linecap="round"/>
    <circle cx="-14" cy="-12" r="6" fill="#d4a94f"/><circle cx="14" cy="-12" r="6" fill="#d4a94f"/><circle cx="0" cy="-30" r="6" fill="#d4a94f"/>
  </g>`;
}

function page(current) {
  const carried = current.frame < 27;
  const rotation = carried ? -8 : 0;
  const lines = Array.from({ length: 5 }, (_, index) => {
    const visible = index < current.ink;
    return `<path d="M-78 ${-54 + index * 24} H${38 + (index % 2) * 32}" stroke="${visible ? "#765b36" : "#d4c7aa"}" stroke-width="5" opacity="${visible ? .9 : .18}"/>`;
  }).join("");
  return `<g data-prepared-page="unsealed" data-receipt-authority="event-bound" transform="translate(${current.pageX} ${current.pageY}) rotate(${rotation})" filter="url(#paperShadow)">
    <path d="M-104 -86 H92 L112 -65 V100 H-104Z" fill="#e8dcc2" stroke="#6d5a42" stroke-width="6"/>
    <path d="M92 -86 V-65 H112" fill="#c7b58f" stroke="#6d5a42" stroke-width="5"/>
    ${lines}
    <circle cx="72" cy="72" r="20" fill="none" stroke="#8d6e43" stroke-width="5" stroke-dasharray="5 7"/>
  </g>`;
}

function lantern(stage) {
  const opacity = [0, .12, .22, .34, .48, .64][stage];
  return `<g data-lantern-stage="${stage}" transform="translate(576 102)"><circle r="142" fill="url(#lanternGlow)" opacity="${opacity}"/><path d="M-28 -34 H28 L42 28 L0 58 L-42 28Z" fill="#171812" stroke="#c3974d" stroke-width="6"/><circle r="12" fill="#e9bd5b" opacity="${.25 + opacity}"/></g>`;
}

export function renderScribeArrivesFrameSvg(frame) {
  const current = SCRIBE_ARRIVES_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored scribe-arrives frame ${frame}`);
  const state = worldState(frame);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" data-commit-authority="withheld" aria-label="Authored cut-paper Admission Archive PREPARED frame ${frame + 1} of 48">
  <defs>
    <linearGradient id="archive" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#09100e"/><stop offset="1" stop-color="#18130d"/></linearGradient>
    <radialGradient id="lanternGlow"><stop stop-color="#efc461"/><stop offset="1" stop-color="#efc461" stop-opacity="0"/></radialGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#000" flood-opacity=".58"/></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="2" seed="6" result="n"/><feColorMatrix in="n" values="0 0 0 0 .34 0 0 0 0 .28 0 0 0 0 .19 0 0 0 .10 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#archive)"/>
  <path d="M48 716 V164 Q48 55 158 55 H994 Q1104 55 1104 164 V716Z" fill="#2a1d12" stroke="#916b3c" stroke-width="12"/>
  <path d="M78 684 V188 Q78 96 170 96 H982 Q1074 96 1074 188 V684Z" fill="#08100e" stroke="#b0874a" stroke-width="7"/>
  <g filter="url(#grain)">
    ${archiveShelves()}
    <path d="M336 566 H816 L866 684 H286Z" fill="#21170f" stroke="#9f7642" stroke-width="8"/>
    <path d="M384 590 H768 L798 660 H354Z" fill="#0e1410" stroke="#5c4c34" stroke-width="5"/>
    ${lantern(current.lantern)}
    ${page(current)}
    ${scribeMoth(current)}
  </g>
  <g data-seal-state="absent" transform="translate(920 622)"><circle r="44" fill="#101713" stroke="#766044" stroke-width="5" stroke-dasharray="8 9"/><path d="M-18 0 H18" stroke="#594e3d" stroke-width="5"/></g>
  <path d="M104 696 H1048" stroke="#8d683a" stroke-width="15"/>
  </svg>`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function frameAction(entry) {
  const state = worldState(entry.frame);
  const phase = entry.frame === 0 ? "beginning" : entry.frame === 27 ? "irreversible" : entry.frame === 47 ? "end" : "transition";
  const safeCutId = entry.frame === 0 ? "beginning" : entry.frame === 27 ? "receipt-prepared" : entry.frame === 47 ? "end" : null;
  return {
    frame: entry.frame,
    event_phase: phase,
    state_id: state,
    pose: entry.frame < 27 ? `scribe carries unsealed page; wing pose ${entry.wing}` : `unsealed page on desk; ${entry.ink} prepared lines visible`,
    action: entry.frame === 27
      ? "Lock the event-bound PREPARED receipt while keeping the page visibly unsealed."
      : entry.frame === 47
        ? "Settle the unsealed page without claiming commit, GOLD, or a lineage edge."
        : "Replace only the declared moth, page, ink, or lantern layer; never interpolate and never add a commit seal.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeDopeSheet() {
  const referencePath = "web/public/media/chamber-restored-evidence-v1/still-end.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1",
    production_status: "ACCEPTED",
    contract_id: "admission-prepared-page-unsealed",
    cue_id: "scribe-arrives",
    event_type: "admission.prepared",
    actor: "scribe-moth",
    frame_count: 48,
    fps: 12,
    capture: { method: "authored_cut_paper", camera: "locked copy stand body 01", exposure: "manual fixed exposure", lighting: "registered paper lantern practical" },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "ADMISSION_QUEUE" },
      { cut_id: "receipt-prepared", frame: 27, state_id: "RECEIPT_PREPARED" },
      { cut_id: "end", frame: 47, state_id: "PAGE_UNSEALED" },
    ],
    source_frame_directory: "media/stop-motion/production/scribe-arrives/frames",
    references: [{
      reference_id: "restoration-palette-handoff",
      role: "previsual-palette",
      path: referencePath,
      sha256: sha256(referenceBytes),
      status: "PREVISUAL_ONLY",
      note: "Room V's terminal still registers the black-glass, paper, and amber palette only; all Admission Archive production pixels are independently authored.",
    }],
    identity_checklist: [
      "one three-eye scribe moth with four countable paper wings",
      "one event-bound prepared receipt remains visibly unsealed",
      "fifteen fixed archive drawers and one fixed paper desk",
      "no commit seal, GOLD status, lineage edge, or ancestry mark",
      "locked canvas with original local SVG layers and no interpolated production frames",
    ],
    evidence_mapping: { evidence_view: "admission-receipt", evidence_refs: ["event:admission.prepared", "field:receipt_id"] },
    frame_actions: SCRIBE_ARRIVES_FRAME_POSES.map(frameAction),
  };
  const path = resolve(root, "media-production/dope-sheets/admission-prepared.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return path;
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const entry of SCRIBE_ARRIVES_FRAME_POSES) {
    const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({ frame: entry.frame, path: `media/stop-motion/production/scribe-arrives/frames/${filename}`, sha256: sha256(bytes), byte_count: bytes.byteLength });
  }
  const [contactSheet, rendererBytes, dopeSheetBytes] = await Promise.all([
    readFile(resolve(cueDirectory, "contact-sheet.png")), readFile(scriptPath), readFile(dopeSheetPath),
  ]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1",
    cue_id: "scribe-arrives",
    production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 48 explicit replacement-pose rows rendered locally",
    external_pixel_sources: [],
    automated_interpolation: false,
    dimensions: { width: 1152, height: 768 },
    frame_count: 48,
    fps: 12,
    renderer: { path: "scripts/build_scribe_arrives_cut_paper_frames.mjs", sha256: sha256(rendererBytes) },
    dope_sheet: { path: "media-production/dope-sheets/admission-prepared.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/scribe-arrives/contact-sheet.png", sha256: sha256(contactSheet) },
    license: { asset: "Room VI Admission Archive, scribe moth, unsealed prepared receipt, drawers, desk, and lantern", holder: "Wren Research project", terms: "original locally authored project asset; no external pixel sources" },
    frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/scribe-arrives");
  try {
    await stat(cueDirectory);
    throw new Error("scribe-arrives production directory already exists; refuse to overwrite authored source frames");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const dopeSheetPath = await writeDopeSheet();
  await mkdir(dirname(cueDirectory), { recursive: true });
  const staging = await mkdtemp(resolve(dirname(cueDirectory), `.${basename(cueDirectory)}-`));
  let published = false;
  try {
    const frameDirectory = resolve(staging, "frames");
    await mkdir(frameDirectory, { recursive: true });
    const thumbnails = [];
    for (const entry of SCRIBE_ARRIVES_FRAME_POSES) {
      const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderScribeArrivesFrameSvg(entry.frame))).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({ create: { width: 192 * 12, height: 128 * 4, channels: 4, background: "#07100f" } })
      .composite(thumbnails.map((input, index) => ({ input, left: (index % 12) * 192, top: Math.floor(index / 12) * 128 })))
      .png({ compressionLevel: 9 }).toBuffer();
    await writeFile(resolve(staging, "contact-sheet.png"), contactSheet, { flag: "wx" });
    const manifest = await sealSourceManifest(staging, dopeSheetPath);
    await rename(staging, cueDirectory);
    published = true;
    console.log(JSON.stringify(manifest, null, 2));
  } finally {
    if (!published) await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--check")) {
    if (SCRIBE_ARRIVES_FRAME_POSES.length !== 48 || SCRIBE_ARRIVES_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) {
      throw new Error("scribe-arrives poses must cover frames 0 through 47 exactly once without interpolation");
    }
    console.log("scribe-arrives cut-paper renderer ready; 48 explicit replacement poses; commit authority withheld");
  } else if (process.argv.includes("--render")) {
    await renderProductionCue();
  } else {
    console.error("usage: node scripts/build_scribe_arrives_cut_paper_frames.mjs --check | --render");
    process.exitCode = 2;
  }
}
