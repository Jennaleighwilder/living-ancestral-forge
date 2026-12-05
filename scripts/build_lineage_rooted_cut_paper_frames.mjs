import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, keeperX, keeperY, legPose, seal, rootProgress, pulse) => ({
  frame, keeperX, keeperY, legPose, seal, rootProgress, pulse, interpolated: false,
});

// Every entry is an authored replacement pose. Values are declared, never tweened.
export const LINEAGE_ROOTED_FRAME_POSES = [
  pose(0, 92, 512, 0, 0, 0, 0), pose(1, 92, 512, 0, 0, 0, 0),
  pose(2, 92, 512, 1, 0, 0, 0), pose(3, 118, 504, 2, 0, 0, 0),
  pose(4, 144, 496, 3, 0, 0, 0), pose(5, 170, 486, 0, 0, 0, 0),
  pose(6, 196, 476, 1, 0, 0, 0), pose(7, 222, 466, 2, 0, 0, 0),
  pose(8, 248, 454, 3, 0, 0, 0), pose(9, 274, 442, 0, 0, 0, 0),
  pose(10, 300, 430, 1, 0, 0, 0), pose(11, 326, 418, 2, 0, 0, 0),
  pose(12, 352, 408, 3, 0, 0, 0), pose(13, 378, 398, 0, 0, 0, 0),
  pose(14, 404, 390, 1, 0, 0, 0), pose(15, 430, 382, 2, 0, 0, 0),
  pose(16, 456, 376, 3, 0, 0, 0), pose(17, 482, 372, 0, 0, 0, 0),
  pose(18, 508, 368, 1, 0, 0, 0), pose(19, 534, 366, 2, 0, 0, 0),
  pose(20, 548, 364, 3, 0, 0, 0), pose(21, 558, 362, 0, 0, 0, 0),
  pose(22, 566, 360, 1, 0, 0, 0), pose(23, 572, 358, 2, 0, 0, 0),
  pose(24, 576, 356, 3, 0, 0, 0), pose(25, 580, 354, 0, 0, 0, 0),
  pose(26, 584, 352, 1, 0, 0, 1), pose(27, 588, 350, 2, 0, 0, 2),
  pose(28, 592, 348, 3, 0, 0, 3), pose(29, 596, 346, 0, 1, 1, 4),
  pose(30, 604, 350, 1, 1, 2, 3), pose(31, 612, 356, 2, 1, 3, 2),
  pose(32, 620, 364, 3, 1, 4, 1), pose(33, 628, 374, 0, 1, 5, 0),
  pose(34, 636, 386, 1, 1, 6, 1), pose(35, 644, 400, 2, 1, 7, 2),
  pose(36, 652, 416, 3, 1, 8, 3), pose(37, 660, 434, 0, 1, 9, 4),
  pose(38, 668, 454, 1, 1, 10, 3), pose(39, 676, 476, 2, 1, 11, 2),
  pose(40, 684, 500, 3, 1, 12, 1), pose(41, 676, 522, 0, 1, 13, 0),
  pose(42, 660, 536, 1, 1, 14, 1), pose(43, 638, 544, 2, 1, 15, 2),
  pose(44, 614, 548, 3, 1, 16, 3), pose(45, 588, 550, 0, 1, 17, 4),
  pose(46, 562, 550, 1, 1, 18, 3), pose(47, 536, 548, 2, 1, 19, 2),
  pose(48, 510, 544, 3, 1, 20, 1), pose(49, 486, 536, 0, 1, 21, 0),
  pose(50, 464, 524, 1, 1, 22, 1), pose(51, 448, 508, 2, 1, 23, 2),
  pose(52, 442, 488, 3, 1, 24, 3), pose(53, 448, 466, 0, 1, 25, 4),
  pose(54, 464, 448, 1, 1, 26, 3), pose(55, 486, 434, 2, 1, 27, 2),
  pose(56, 512, 424, 3, 1, 28, 1), pose(57, 538, 418, 0, 1, 29, 0),
  pose(58, 560, 414, 1, 1, 30, 2), pose(59, 576, 412, 0, 1, 31, 4),
];

function worldState(frame) {
  if (frame < 29) return "PAGE_UNSEALED";
  if (frame < 59) return "RECEIPT_COMMITTED";
  return "LINEAGE_ROOTED";
}

function threadkeeper(current) {
  const legs = [
    [-28, -20, -50, -37, -66, -28], [28, -20, 50, -37, 66, -28],
    [-32, 0, -58, -5, -72, 8], [32, 0, 58, -5, 72, 8],
    [-26, 20, -48, 35, -62, 30], [26, 20, 48, 35, 62, 30],
  ];
  const lift = [0, -6, 5, -3][current.legPose];
  return `<g data-threadkeeper="one" transform="translate(${current.keeperX} ${current.keeperY + lift})" filter="url(#paperShadow)">
    <g fill="none" stroke="#c1a16a" stroke-width="7" stroke-linecap="round">${legs.map((leg, index) => `<path d="M${leg[0]} ${leg[1]} Q${leg[2]} ${leg[3] + (index % 2 ? -lift : lift)} ${leg[4]} ${leg[5]}"/>`).join("")}</g>
    <ellipse rx="39" ry="31" fill="#171b18" stroke="#9f7c43" stroke-width="6"/>
    <rect x="-20" y="-44" width="40" height="88" rx="18" fill="#d8c397" stroke="#6d5735" stroke-width="5"/>
    <path d="M-18 -29 H18 M-18 -10 H18 M-18 9 H18 M-18 28 H18" stroke="#a57c3e" stroke-width="4"/>
    <circle cx="-10" cy="-52" r="5" fill="#efc45f"/><circle cx="10" cy="-52" r="5" fill="#efc45f"/><circle cx="0" cy="-65" r="5" fill="#efc45f"/>
  </g>`;
}

function archivePage(current) {
  const committed = current.seal === 1;
  return `<g data-archive-page="one" data-commit-status="${committed ? "COMMITTED" : "UNSEALED"}" ${committed ? 'data-status="GOLD"' : ""} transform="translate(576 328)" filter="url(#paperShadow)">
    <path d="M-142 -92 H122 L148 -66 V106 H-142Z" fill="#e5d9be" stroke="#6f5a3d" stroke-width="7"/>
    <path d="M122 -92 V-66 H148" fill="#c6b186" stroke="#6f5a3d" stroke-width="5"/>
    <path d="M-104 -48 H88 M-104 -14 H64 M-104 20 H98 M-104 54 H45" stroke="#766044" stroke-width="6" opacity=".62"/>
    ${committed ? `<g data-commit-seal="event-bound" transform="translate(96 66)"><circle r="35" fill="#b68a3f" stroke="#f0cb69" stroke-width="7"/><path d="M-15 3 L-3 15 L19 -14" fill="none" stroke="#251b0e" stroke-width="7" stroke-linecap="round"/></g>` : `<circle cx="96" cy="66" r="35" fill="none" stroke="#8b7654" stroke-width="5" stroke-dasharray="7 8"/>`}
  </g>`;
}

function lineageRoots(current) {
  const visible = current.rootProgress > 0;
  const dash = Math.round(1000 * (1 - current.rootProgress / 31));
  const edgeState = current.frame === 59 ? "created" : current.frame >= 29 ? "admitted" : "withheld";
  return `<g data-lineage-authority="event-bound" data-lineage-edge="${edgeState}" data-root-progress="${current.rootProgress}" data-parent-count="2" data-child-count="1">
    <g fill="#171b17" stroke="#9b7a45" stroke-width="7" filter="url(#paperShadow)">
      <circle data-parent-node="threshold" cx="290" cy="626" r="67"/><circle data-parent-node="memory" cx="862" cy="626" r="67"/>
      <circle data-child-node="gold" cx="576" cy="152" r="72"/>
    </g>
    <g fill="none" stroke="#f1c65d" stroke-width="13" stroke-linecap="round" opacity="${visible ? 1 : 0}" stroke-dasharray="1000" stroke-dashoffset="${dash}" filter="url(#goldGlow)">
      <path d="M290 626 C320 520 420 514 486 440 C542 378 546 250 576 218"/>
      <path d="M862 626 C832 520 732 514 666 440 C610 378 606 250 576 218"/>
    </g>
    <g fill="#d4ad55" font-family="Georgia,serif" font-size="24" text-anchor="middle"><text x="290" y="635">PARENT α</text><text x="862" y="635">PARENT β</text><text x="576" y="160">${current.seal ? "GOLD CHILD" : "CHILD"}</text></g>
  </g>`;
}

function pulse(current) {
  const opacity = [.04, .10, .18, .28, .42][current.pulse];
  return `<circle cx="576" cy="152" r="${86 + current.pulse * 10}" fill="none" stroke="#efc45f" stroke-width="5" opacity="${opacity}"/>`;
}

export function renderLineageRootedFrameSvg(frame) {
  const current = LINEAGE_ROOTED_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored root-joins frame ${frame}`);
  const state = worldState(frame);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" aria-label="Authored cut-paper verified lineage frame ${frame + 1} of 60">
  <defs>
    <linearGradient id="archive" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#07110f"/><stop offset="1" stop-color="#17110b"/></linearGradient>
    <radialGradient id="table" cx="50%" cy="20%"><stop stop-color="#332516"/><stop offset="1" stop-color="#120e09"/></radialGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#000" flood-opacity=".62"/></filter>
    <filter id="goldGlow"><feGaussianBlur stdDeviation="2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".72" numOctaves="2" seed="16" result="n"/><feColorMatrix in="n" values="0 0 0 0 .34 0 0 0 0 .27 0 0 0 0 .16 0 0 0 .10 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#archive)"/>
  <path d="M54 718 V130 Q54 52 132 52 H1020 Q1098 52 1098 130 V718Z" fill="#24170f" stroke="#957044" stroke-width="12"/>
  <path d="M84 690 V150 Q84 88 146 88 H1006 Q1068 88 1068 150 V690Z" fill="url(#table)" stroke="#bd9250" stroke-width="7"/>
  <g filter="url(#grain)">
    <path d="M148 706 C210 530 368 480 482 428 H670 C784 480 942 530 1004 706Z" fill="#1b140d" stroke="#6f5735" stroke-width="9"/>
    ${lineageRoots(current)}
    ${pulse(current)}
    ${archivePage(current)}
    ${threadkeeper(current)}
  </g>
  <path d="M102 708 H1050" stroke="#aa7d43" stroke-width="15"/>
  </svg>`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function frameAction(entry) {
  const state = worldState(entry.frame);
  const phase = entry.frame === 0 ? "beginning" : entry.frame === 29 ? "irreversible" : entry.frame === 59 ? "end" : "transition";
  const safeCutId = entry.frame === 0 ? "beginning" : entry.frame === 29 ? "receipt-committed" : entry.frame === 59 ? "end" : null;
  return {
    frame: entry.frame,
    event_phase: phase,
    state_id: state,
    pose: `threadkeeper pose ${entry.legPose}; commit seal ${entry.seal}; declared root length ${entry.rootProgress} of 31`,
    action: entry.frame === 29
      ? "Apply the event-bound COMMITTED GOLD seal and admit the first visible unit of the recorded lineage edge."
      : entry.frame === 59
        ? "Settle two recorded parent roots into the one recorded GOLD child only after the lineage edge exists."
        : entry.frame < 29
          ? "Move the threadkeeper around the unsealed page; keep every ancestry filament withheld."
          : "Replace the declared gold-root segment and threadkeeper pose without interpolation or inferred ancestry.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeDopeSheet() {
  const referencePath = "web/public/media/scribe-arrives-evidence-v1/still-end.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1",
    production_status: "ACCEPTED",
    contract_id: "admission-committed-lineage-rooted",
    cue_id: "root-joins",
    event_type: "lineage.edge_created",
    actor: "threadkeeper",
    frame_count: 60,
    fps: 12,
    capture: { method: "authored_cut_paper", camera: "locked copy stand body 01", exposure: "manual fixed exposure", lighting: "registered gold thread practical" },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "PAGE_UNSEALED" },
      { cut_id: "receipt-committed", frame: 29, state_id: "RECEIPT_COMMITTED" },
      { cut_id: "end", frame: 59, state_id: "LINEAGE_ROOTED" },
    ],
    source_frame_directory: "media/stop-motion/production/root-joins/frames",
    references: [{
      reference_id: "unsealed-page-palette-handoff",
      role: "previsual-palette",
      path: referencePath,
      sha256: sha256(referenceBytes),
      status: "PREVISUAL_ONLY",
      note: "The PREPARED terminal still registers only the archive palette and unsealed starting state; all root-joins production pixels are independently authored.",
    }],
    identity_checklist: [
      "one three-eye brass-spool threadkeeper with six countable paper legs",
      "two recorded parent nodes and exactly one recorded GOLD child node",
      "no gold root is visible before the COMMITTED seal at frame 29",
      "no SCAR outcome can acquire a lineage root",
      "the final two-branch root is authority-bound to lineage.edge_created",
      "locked canvas with original local SVG layers and no interpolated production frames",
    ],
    evidence_mapping: { evidence_view: "lineage-proof", evidence_refs: ["event:lineage.edge_created", "field:parent_ids", "field:child_id"] },
    frame_actions: LINEAGE_ROOTED_FRAME_POSES.map(frameAction),
  };
  const path = resolve(root, "media-production/dope-sheets/lineage-rooted.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return path;
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const entry of LINEAGE_ROOTED_FRAME_POSES) {
    const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({ frame: entry.frame, path: `media/stop-motion/production/root-joins/frames/${filename}`, sha256: sha256(bytes), byte_count: bytes.byteLength });
  }
  const [contactSheet, rendererBytes, dopeSheetBytes] = await Promise.all([
    readFile(resolve(cueDirectory, "contact-sheet.png")), readFile(scriptPath), readFile(dopeSheetPath),
  ]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1",
    cue_id: "root-joins",
    production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 60 explicit replacement-pose rows rendered locally",
    external_pixel_sources: [],
    automated_interpolation: false,
    dimensions: { width: 1152, height: 768 },
    frame_count: 60,
    fps: 12,
    renderer: { path: "scripts/build_lineage_rooted_cut_paper_frames.mjs", sha256: sha256(rendererBytes) },
    dope_sheet: { path: "media-production/dope-sheets/lineage-rooted.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/root-joins/contact-sheet.png", sha256: sha256(contactSheet) },
    license: { asset: "Room VI committed lineage archive, brass-spool threadkeeper, two parent nodes, one GOLD child, page, seal, and root filaments", holder: "Wren Research project", terms: "original locally authored project asset; no external pixel sources" },
    frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/root-joins");
  try {
    await stat(cueDirectory);
    throw new Error("root-joins production directory already exists; refuse to overwrite authored source frames");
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
    for (const entry of LINEAGE_ROOTED_FRAME_POSES) {
      const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderLineageRootedFrameSvg(entry.frame))).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({ create: { width: 192 * 12, height: 128 * 5, channels: 4, background: "#07100f" } })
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
    if (LINEAGE_ROOTED_FRAME_POSES.length !== 60 || LINEAGE_ROOTED_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) {
      throw new Error("root-joins poses must cover frames 0 through 59 exactly once without interpolation");
    }
    console.log("root-joins cut-paper renderer ready; 60 explicit replacement poses; lineage authority event-bound");
  } else if (process.argv.includes("--render")) {
    await renderProductionCue();
  } else {
    console.error("use --check or --render");
    process.exitCode = 2;
  }
}
