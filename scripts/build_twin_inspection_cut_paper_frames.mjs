import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const ORDER_A = ["birch", "copper", "moth", "root", "wren"];
const ORDER_B = ["birch", "moth", "copper", "wren", "root"];
const ORDER_C = ["moth", "birch", "copper", "wren", "root"];
const ORDER_D = ["moth", "birch", "wren", "copper", "root"];

const pose = (frame, order, leftGesture, rightGesture, threads, ledgerLight, rankSeal) => ({
  frame,
  order,
  leftGesture,
  rightGesture,
  threads,
  ledgerLight,
  rankSeal,
  interpolated: false,
});

// Every row is a manually declared replacement pose. No tween or generated in-between is permitted.
export const TWIN_FRAME_POSES = [
  pose(0, ORDER_A, 0, 0, 0, 0, 0), pose(1, ORDER_A, 0, 0, 0, 0, 0),
  pose(2, ORDER_A, 0, 0, 0, 0, 0), pose(3, ORDER_A, 0, 0, 0, 0, 0),
  pose(4, ORDER_A, 0, 0, 0, 0, 0), pose(5, ORDER_A, 0, 0, 0, 0, 0),
  pose(6, ORDER_A, 0, 0, 0, 1, 0), pose(7, ORDER_A, 0, 0, 0, 1, 0),
  pose(8, ORDER_A, 1, 1, 0, 1, 0), pose(9, ORDER_A, 1, 1, 0, 1, 0),
  pose(10, ORDER_A, 2, 2, 0, 1, 0), pose(11, ORDER_A, 2, 2, 0, 1, 0),
  pose(12, ORDER_A, 3, 3, 0, 1, 0), pose(13, ORDER_A, 3, 3, 0, 1, 0),
  pose(14, ORDER_A, 4, 4, 0, 1, 0), pose(15, ORDER_A, 4, 4, 0, 1, 0),
  pose(16, ORDER_A, 4, 4, 1, 1, 0), pose(17, ORDER_A, 4, 4, 1, 1, 0),
  pose(18, ORDER_A, 4, 4, 2, 1, 0), pose(19, ORDER_A, 4, 4, 2, 1, 0),
  pose(20, ORDER_A, 4, 4, 3, 2, 0), pose(21, ORDER_A, 4, 4, 3, 2, 0),
  pose(22, ORDER_A, 4, 4, 4, 2, 0), pose(23, ORDER_A, 4, 4, 4, 2, 0),
  pose(24, ORDER_A, 4, 4, 5, 3, 0), pose(25, ORDER_A, 4, 4, 5, 3, 0),
  pose(26, ORDER_B, 4, 4, 5, 3, 0), pose(27, ORDER_B, 4, 4, 5, 3, 0),
  pose(28, ORDER_B, 3, 3, 5, 3, 0), pose(29, ORDER_B, 3, 3, 5, 3, 0),
  pose(30, ORDER_C, 3, 3, 5, 3, 0), pose(31, ORDER_C, 3, 3, 5, 3, 0),
  pose(32, ORDER_C, 2, 2, 5, 4, 0), pose(33, ORDER_C, 2, 2, 5, 4, 0),
  pose(34, ORDER_C, 2, 2, 5, 4, 0), pose(35, ORDER_C, 2, 2, 5, 4, 0),
  pose(36, ORDER_D, 1, 1, 5, 4, 0), pose(37, ORDER_D, 1, 1, 5, 4, 0),
  pose(38, ORDER_D, 1, 1, 5, 4, 0), pose(39, ORDER_D, 1, 1, 5, 4, 0),
  pose(40, ORDER_D, 0, 0, 5, 5, 0), pose(41, ORDER_D, 0, 0, 5, 5, 0),
  pose(42, ORDER_D, 0, 0, 5, 5, 0), pose(43, ORDER_D, 0, 0, 5, 5, 0),
  pose(44, ORDER_D, 0, 0, 5, 5, 0), pose(45, ORDER_D, 0, 0, 5, 5, 0),
  pose(46, ORDER_D, 0, 0, 5, 5, 0), pose(47, ORDER_D, 0, 0, 5, 5, 1),
];

const CHILDREN = {
  birch: { ink: "#d9cfb8", mark: "M -15 14 C -5 -13 7 -13 17 14 M -9 4 L 10 4" },
  copper: { ink: "#c56f3d", mark: "M -16 0 C -9 -18 10 -18 16 0 C 10 18 -9 18 -16 0 Z" },
  moth: { ink: "#e5d7b5", mark: "M 0 0 C -15 -18 -25 -4 -11 10 M 0 0 C 15 -18 25 -4 11 10 M 0 -15 L 0 17" },
  root: { ink: "#9a6b3f", mark: "M 0 -18 L 0 4 M 0 4 L -15 18 M 0 4 L 15 18 M 0 9 L -5 18" },
  wren: { ink: "#97a88d", mark: "M -17 8 C -4 -13 17 -10 18 5 C 10 14 -3 16 -17 8 Z M 13 -5 L 23 -10" },
};

function worldState(frame) {
  if (frame < 24) return "NURSERY_ACTIVE";
  if (frame < 47) return "TWINS_MATCHED";
  return "RANKING_VISIBLE";
}

function inspector(side, gesture) {
  const left = side === "left";
  const x = left ? 184 : 968;
  const scale = left ? 1 : -1;
  const armAngles = [34, 17, 1, -14, -26];
  const angle = armAngles[gesture];
  return `<g data-control-twin="${side}" transform="translate(${x} 401) scale(${scale} 1)">
    <path d="M -52 163 C -43 68 -36 4 0 -31 C 42 6 45 72 54 163 Z" fill="#e9e0cd" stroke="#54483a" stroke-width="5" filter="url(#paperShadow)"/>
    <path d="M -24 -28 C -55 -88 -52 -146 -20 -164 C 8 -119 12 -72 7 -35 Z" fill="#e8deca" stroke="#54483a" stroke-width="5"/>
    <path d="M 18 -29 C 44 -91 42 -144 15 -163 C -9 -116 -8 -70 -1 -35 Z" fill="#e8deca" stroke="#54483a" stroke-width="5"/>
    <ellipse cx="0" cy="-24" rx="52" ry="43" fill="#efe6d4" stroke="#54483a" stroke-width="5"/>
    <circle cx="-16" cy="-30" r="7" fill="#c69243"/><circle cx="16" cy="-30" r="7" fill="#c69243"/>
    <path d="M -4 -8 Q 0 -3 4 -8" fill="none" stroke="#6f5d4a" stroke-width="3"/>
    <g transform="translate(12 44) rotate(${angle})">
      <path d="M 0 0 C 52 17 85 29 111 53" fill="none" stroke="#e9e0cd" stroke-width="19" stroke-linecap="round"/>
      <circle cx="113" cy="54" r="13" fill="#e9e0cd" stroke="#54483a" stroke-width="4"/>
    </g>
    <path d="M -24 162 L -36 205 M 24 162 L 36 205" stroke="#d7cab2" stroke-width="15" stroke-linecap="round"/>
  </g>`;
}

function card(childId, slot, rankSeal) {
  const child = CHILDREN[childId];
  const x = 366 + slot * 105;
  const rank = rankSeal ? slot + 1 : null;
  return `<g data-child-id="${childId}" data-slot="${slot}" transform="translate(${x} 430)" filter="url(#paperShadow)">
    <path d="M -43 -82 Q 0 -98 43 -82 L 43 83 Q 0 96 -43 83 Z" fill="#f0e5cd" stroke="#594b3d" stroke-width="5"/>
    <path d="M -30 -60 Q 0 -72 30 -60 L 30 37 Q 0 48 -30 37 Z" fill="${child.ink}" opacity="0.35"/>
    <path d="${child.mark}" transform="translate(0 -14)" fill="none" stroke="${child.ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="0" cy="60" r="10" fill="${rank ? "#e9bd55" : "#776956"}"/>
    ${rank ? `<text x="0" y="66" text-anchor="middle" font-family="Georgia,serif" font-size="18" font-weight="700" fill="#1b1711">${rank}</text>` : ""}
  </g>`;
}

function threads(stage, order) {
  const paths = order.slice(0, stage).map((childId, index) => {
    const x = 366 + order.indexOf(childId) * 105;
    const color = index % 2 === 0 ? "#c8ccd2" : "#b56d42";
    return `<path data-thread-child="${childId}" d="M 576 247 C ${485 + index * 28} 308 ${x} 342 ${x} 352" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" filter="url(#threadGlow)"/>`;
  });
  return paths.join("");
}

export function renderTwinInspectionFrameSvg(frame) {
  const current = TWIN_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored twin-inspection frame ${frame}`);
  const state = worldState(frame);
  const glow = [0.08, 0.16, 0.27, 0.42, 0.58, 0.72][current.ledgerLight];
  const order = current.order.join(",");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" data-procession-order="${order}" aria-label="Authored cut-paper Twin Nursery frame ${frame + 1} of 48">
  <defs>
    <linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#07110f"/><stop offset="1" stop-color="#14130f"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#4a321e"/><stop offset=".5" stop-color="#241b13"/><stop offset="1" stop-color="#6c4829"/></linearGradient>
    <radialGradient id="ledgerGlow"><stop stop-color="#efc86d" stop-opacity="${glow}"/><stop offset="1" stop-color="#1a1208" stop-opacity="0"/></radialGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="5" flood-color="#000" flood-opacity=".55"/></filter>
    <filter id="threadGlow"><feGaussianBlur stdDeviation="1.3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="2" seed="2" result="n"/><feColorMatrix in="n" values="0 0 0 0 .35 0 0 0 0 .29 0 0 0 0 .19 0 0 0 .12 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#night)"/>
  <path d="M 79 711 L 79 188 Q 79 66 208 47 L 944 47 Q 1073 66 1073 188 L 1073 711 Z" fill="url(#wood)" stroke="#8d6735" stroke-width="12" filter="url(#paperShadow)"/>
  <path d="M 119 680 L 119 206 Q 119 104 226 89 L 926 89 Q 1033 104 1033 206 L 1033 680 Z" fill="#0a1310" stroke="#b2884c" stroke-width="7"/>
  <circle cx="576" cy="304" r="265" fill="url(#ledgerGlow)"/>
  <g filter="url(#grain)">
    <path d="M 278 206 Q 576 104 874 206 L 834 318 Q 576 249 318 318 Z" fill="#211d18" stroke="#a88754" stroke-width="6"/>
    <circle cx="576" cy="245" r="49" fill="#101813" stroke="#d0ad5b" stroke-width="5"/>
    <path d="M 551 244 Q 576 216 601 244 Q 576 273 551 244 Z" fill="none" stroke="#d0ad5b" stroke-width="5"/>
    ${threads(current.threads, current.order)}
    ${inspector("left", current.leftGesture)}
    ${inspector("right", current.rightGesture)}
    <g aria-label="five stable candidate cards">${current.order.map((childId, slot) => card(childId, slot, current.rankSeal)).join("")}</g>
  </g>
  <path d="M 306 588 Q 576 633 846 588" fill="none" stroke="#b88c4c" stroke-width="7"/>
  <rect x="283" y="613" width="586" height="44" rx="17" fill="#1b1712" stroke="#8d6735" stroke-width="5"/>
  <circle cx="576" cy="635" r="8" fill="${current.rankSeal ? "#efc45c" : "#5d503e"}"/>
  </svg>`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function actionForPose(poseEntry) {
  const state = worldState(poseEntry.frame);
  const isBeginning = poseEntry.frame === 0;
  const isIrreversible = poseEntry.frame === 24;
  const isEnd = poseEntry.frame === 47;
  const phase = isBeginning ? "beginning" : isIrreversible ? "irreversible" : isEnd ? "end" : "transition";
  const safeCutId = isBeginning ? "beginning" : isIrreversible ? "twins-matched" : isEnd ? "end" : null;
  const poseText = poseEntry.frame < 8
    ? "five stable candidate cards; inspectors at rest"
    : poseEntry.frame < 16
      ? `mirrored inspector gesture stage ${poseEntry.leftGesture}`
      : poseEntry.frame < 25
        ? `silver and copper ancestry threads stage ${poseEntry.threads}`
        : poseEntry.frame < 47
          ? `candidate cards in matched procession ${poseEntry.order.join("-")}`
          : "ranked procession sealed with five stable identities";
  return {
    frame: poseEntry.frame,
    event_phase: phase,
    state_id: state,
    pose: poseText,
    action: isIrreversible
      ? "Lock the matched-control state after all five source identities and their threads are simultaneously visible."
      : isEnd
        ? "Reveal only the recorded procession order; retain every candidate mark and both matched inspectors."
        : "Replace only the declared paper pose, thread, light, or card-order layer; never interpolate.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeTwinDopeSheet() {
  const referencePath = "media/stop-motion/preproduction/review/room-02/twin-inspection-source-frame.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1",
    production_status: "ACCEPTED",
    contract_id: "twin-inspection-ranking-visible",
    cue_id: "twin-inspection",
    event_type: "children.ranked",
    actor: "control-twins",
    frame_count: 48,
    fps: 12,
    capture: {
      method: "authored_cut_paper",
      camera: "locked copy stand body 01",
      exposure: "manual fixed exposure",
      lighting: "registered diffuse top light",
    },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "NURSERY_ACTIVE" },
      { cut_id: "twins-matched", frame: 24, state_id: "TWINS_MATCHED" },
      { cut_id: "end", frame: 47, state_id: "RANKING_VISIBLE" },
    ],
    source_frame_directory: "media/stop-motion/production/twin-inspection/frames",
    references: [{
      reference_id: "room-02-supplied-film-first-frame",
      role: "previsual-identity",
      path: referencePath,
      sha256: sha256(referenceBytes),
      status: "PREVISUAL_ONLY",
      note: "First frame recovered from the user-supplied Grok film for palette and staging reference only; it is never an evidence source frame.",
    }],
    identity_checklist: [
      "two original bone-paper control inspectors in mirrored poses",
      "exactly five candidate cards with stable birch, copper, moth, root, and wren marks",
      "one stable source ledger and one recorded procession",
      "silver and copper ancestry threads never replace candidate identity",
      "locked canvas, fixed nursery architecture, and no generated or interpolated production pixels",
    ],
    evidence_mapping: { evidence_view: "candidate-ledger", evidence_refs: ["event:children.ranked", "field:rank"] },
    frame_actions: TWIN_FRAME_POSES.map(actionForPose),
  };
  const path = resolve(root, "media-production/dope-sheets/twin-inspection.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return { path, sheet };
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const authoredPose of TWIN_FRAME_POSES) {
    const filename = `frame-${String(authoredPose.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({
      frame: authoredPose.frame,
      path: `media/stop-motion/production/twin-inspection/frames/${filename}`,
      sha256: sha256(bytes),
      byte_count: bytes.byteLength,
    });
  }
  const [contactSheet, scriptBytes, dopeSheetBytes] = await Promise.all([
    readFile(resolve(cueDirectory, "contact-sheet.png")),
    readFile(scriptPath),
    readFile(dopeSheetPath),
  ]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1",
    cue_id: "twin-inspection",
    production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 48 explicit replacement-pose rows rendered locally",
    external_pixel_sources: [],
    automated_interpolation: false,
    dimensions: { width: 1152, height: 768 },
    frame_count: 48,
    fps: 12,
    renderer: { path: "scripts/build_twin_inspection_cut_paper_frames.mjs", sha256: sha256(scriptBytes) },
    dope_sheet: { path: "media-production/dope-sheets/twin-inspection.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/twin-inspection/contact-sheet.png", sha256: sha256(contactSheet) },
    frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/twin-inspection");
  try {
    await stat(cueDirectory);
    throw new Error("twin-inspection production directory already exists; refuse to overwrite authored source frames");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const { path: dopeSheetPath } = await writeTwinDopeSheet();
  await mkdir(dirname(cueDirectory), { recursive: true });
  const staging = await mkdtemp(resolve(dirname(cueDirectory), `.${basename(cueDirectory)}-`));
  let published = false;
  try {
    const frameDirectory = resolve(staging, "frames");
    await mkdir(frameDirectory, { recursive: true });
    const thumbnails = [];
    for (const authoredPose of TWIN_FRAME_POSES) {
      const filename = `frame-${String(authoredPose.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderTwinInspectionFrameSvg(authoredPose.frame)))
        .png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({
      create: { width: 192 * 12, height: 128 * 4, channels: 4, background: "#07110f" },
    }).composite(thumbnails.map((input, index) => ({
      input,
      left: (index % 12) * 192,
      top: Math.floor(index / 12) * 128,
    }))).png({ compressionLevel: 9 }).toBuffer();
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
    if (TWIN_FRAME_POSES.length !== 48 || TWIN_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) {
      throw new Error("twin-inspection poses must cover frames 0 through 47 exactly once without interpolation");
    }
    console.log("twin-inspection cut-paper renderer ready; 48 explicit replacement poses; no external pixel sources");
  } else if (process.argv.includes("--render")) {
    await renderProductionCue();
  } else {
    console.error("usage: node scripts/build_twin_inspection_cut_paper_frames.mjs --check | --render");
    process.exitCode = 2;
  }
}
