import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, black, tear, pageX, pageY, rotation, mothX, mothY, wing, lantern) => ({
  frame, black, tear, pageX, pageY, rotation, mothX, mothY, wing, lantern, interpolated: false,
});

export const ADMISSION_ABORTED_FRAME_POSES = [
  pose(0, 0, 0, 576, 430, 0, 158, 338, 0, 5), pose(1, 0, 0, 576, 430, 0, 176, 318, 1, 5),
  pose(2, 0, 0, 576, 430, 0, 194, 298, 2, 5), pose(3, 0, 0, 576, 430, 0, 212, 278, 3, 5),
  pose(4, 1, 0, 576, 430, 0, 230, 258, 0, 5), pose(5, 1, 0, 576, 430, 0, 248, 238, 1, 5),
  pose(6, 1, 0, 576, 430, 0, 266, 218, 2, 5), pose(7, 1, 0, 576, 430, 0, 284, 198, 3, 5),
  pose(8, 2, 0, 576, 430, 0, 302, 182, 0, 4), pose(9, 2, 0, 576, 430, 0, 320, 170, 1, 4),
  pose(10, 2, 0, 576, 430, 0, 338, 166, 2, 4), pose(11, 2, 0, 576, 430, 0, 356, 170, 3, 4),
  pose(12, 3, 0, 576, 430, 0, 374, 182, 0, 3), pose(13, 3, 0, 576, 430, 0, 392, 198, 1, 3),
  pose(14, 3, 0, 576, 430, 0, 410, 218, 2, 3), pose(15, 3, 0, 576, 430, 0, 428, 242, 3, 3),
  pose(16, 4, 0, 576, 430, 0, 446, 270, 0, 2), pose(17, 4, 0, 576, 430, 0, 464, 298, 1, 2),
  pose(18, 4, 0, 576, 430, 0, 482, 326, 2, 2), pose(19, 4, 0, 576, 430, 0, 500, 350, 3, 2),
  pose(20, 4, 1, 576, 430, 0, 518, 370, 0, 1), pose(21, 4, 1, 576, 430, 0, 500, 350, 1, 1),
  pose(22, 4, 1, 576, 430, 0, 482, 326, 2, 1), pose(23, 4, 1, 576, 430, 0, 464, 298, 3, 1),
  pose(24, 5, 2, 576, 430, 0, 446, 270, 0, 0), pose(25, 5, 2, 576, 430, 0, 428, 242, 1, 0),
  pose(26, 5, 2, 594, 434, 2, 410, 218, 2, 0), pose(27, 5, 2, 612, 438, 4, 392, 198, 3, 0),
  pose(28, 5, 3, 630, 442, 6, 374, 182, 0, 0), pose(29, 5, 3, 648, 446, 8, 356, 170, 1, 0),
  pose(30, 5, 3, 666, 450, 10, 338, 166, 2, 0), pose(31, 5, 3, 684, 454, 12, 320, 170, 3, 0),
  pose(32, 5, 4, 702, 458, 14, 302, 182, 0, 0), pose(33, 5, 4, 720, 462, 16, 284, 198, 1, 0),
  pose(34, 5, 4, 738, 466, 18, 266, 218, 2, 0), pose(35, 5, 4, 756, 470, 20, 248, 238, 3, 0),
  pose(36, 5, 5, 774, 474, 22, 230, 258, 0, 0), pose(37, 5, 5, 792, 478, 24, 212, 278, 1, 0),
  pose(38, 5, 5, 810, 482, 26, 194, 298, 2, 0), pose(39, 5, 5, 828, 486, 28, 176, 318, 3, 0),
  pose(40, 5, 5, 846, 490, 30, 158, 338, 0, 0), pose(41, 5, 5, 864, 494, 32, 140, 362, 1, 0),
  pose(42, 5, 5, 882, 498, 34, 122, 390, 2, 0), pose(43, 5, 5, 900, 502, 36, 104, 418, 3, 0),
  pose(44, 5, 5, 918, 506, 38, 86, 448, 0, 0), pose(45, 5, 5, 936, 510, 40, 68, 480, 1, 0),
  pose(46, 5, 5, 946, 514, 42, 50, 514, 2, 0), pose(47, 5, 5, 946, 514, 42, 32, 550, 0, 0),
];

function worldState(frame) {
  if (frame < 24) return "PAGE_UNSEALED";
  if (frame < 47) return "PAGE_BLACKENED";
  return "ADMISSION_ABORTED";
}

function archiveShelves() {
  return Array.from({ length: 15 }, (_, index) => {
    const x = 112 + (index % 5) * 188;
    const y = 168 + Math.floor(index / 5) * 126;
    return `<g transform="translate(${x} ${y})"><rect width="148" height="88" rx="6" fill="#241a11" stroke="#8d693b" stroke-width="5"/><path d="M18 25 H130 M18 62 H130" stroke="#4f402d" stroke-width="4"/><circle cx="74" cy="44" r="7" fill="#6f5839"/></g>`;
  }).join("");
}

function moth(current) {
  const angles = [[-10, 10], [-25, 25], [-40, 40], [-20, 20]][current.wing];
  return `<g data-scribe-moth="one" transform="translate(${current.mothX} ${current.mothY}) scale(.78)" filter="url(#paperShadow)">
    <g transform="rotate(${angles[0]})"><path d="M-12 -4 C-76 -80 -154 -68 -146 -4 C-102 42 -48 42 -8 22Z" fill="#d8ceba" stroke="#675744" stroke-width="6"/></g>
    <g transform="rotate(${angles[1]})"><path d="M12 -4 C76 -80 154 -68 146 -4 C102 42 48 42 8 22Z" fill="#d8ceba" stroke="#675744" stroke-width="6"/></g>
    <path d="M-18 8 Q0 92 18 8Z" fill="#111713" stroke="#8d6d43" stroke-width="6"/><ellipse cx="0" cy="-11" rx="38" ry="32" fill="#e4d8c3" stroke="#655541" stroke-width="6"/>
    <circle cx="-14" cy="-12" r="6" fill="#a67f44"/><circle cx="14" cy="-12" r="6" fill="#a67f44"/><circle cx="0" cy="-30" r="6" fill="#a67f44"/>
  </g>`;
}

function blackenedPage(current) {
  const fills = ["#e8dcc2", "#c8b997", "#9a8c72", "#6c6353", "#3b3933", "#141816"];
  const ink = fills[current.black];
  const tearPaths = ["", "M-104 54 L-74 34", "M-104 54 L-52 20", "M-104 54 L-22 -2", "M-104 54 L12 -22", "M-104 54 L48 -42"];
  return `<g data-aborted-page="preserved" data-failure-reason="event-bound" transform="translate(${current.pageX} ${current.pageY}) rotate(${current.rotation})" filter="url(#paperShadow)">
    <path d="M-104 -86 H92 L112 -65 V100 H-104Z" fill="${ink}" stroke="#66543e" stroke-width="6"/>
    <path d="M92 -86 V-65 H112" fill="#b0a282" stroke="#66543e" stroke-width="5"/>
    <path d="M-78 -52 H64 M-78 -26 H42 M-78 0 H72 M-78 26 H34" stroke="${current.black >= 4 ? "#050707" : "#6f5937"}" stroke-width="6" opacity=".9"/>
    <path d="${tearPaths[current.tear]}" fill="none" stroke="#a64935" stroke-width="8" stroke-linecap="round"/>
    <circle cx="72" cy="72" r="20" fill="none" stroke="#695944" stroke-width="5" stroke-dasharray="5 7"/>
  </g>`;
}

function lantern(stage) {
  const opacity = [0, .08, .16, .25, .38, .56][stage];
  return `<g data-lantern-stage="${stage}" transform="translate(576 102)"><circle r="142" fill="url(#lanternGlow)" opacity="${opacity}"/><path d="M-28 -34 H28 L42 28 L0 58 L-42 28Z" fill="#171812" stroke="#8d6d42" stroke-width="6"/><circle r="12" fill="#d0a653" opacity="${opacity}"/></g>`;
}

export function renderAdmissionAbortedFrameSvg(frame) {
  const current = ADMISSION_ABORTED_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored admission-aborted frame ${frame}`);
  const state = worldState(frame);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" data-abort-authority="event-bound" aria-label="Authored cut-paper Admission Archive ABORTED frame ${frame + 1} of 48">
  <defs><linearGradient id="archive" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#08100e"/><stop offset="1" stop-color="#18110c"/></linearGradient><radialGradient id="lanternGlow"><stop stop-color="#e6b85a"/><stop offset="1" stop-color="#e6b85a" stop-opacity="0"/></radialGradient><filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#000" flood-opacity=".62"/></filter><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="2" seed="7" result="n"/><feColorMatrix in="n" values="0 0 0 0 .30 0 0 0 0 .24 0 0 0 0 .17 0 0 0 .10 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter></defs>
  <rect width="1152" height="768" fill="url(#archive)"/><path d="M48 716 V164 Q48 55 158 55 H994 Q1104 55 1104 164 V716Z" fill="#281b11" stroke="#8e6638" stroke-width="12"/><path d="M78 684 V188 Q78 96 170 96 H982 Q1074 96 1074 188 V684Z" fill="#070d0c" stroke="#a57d45" stroke-width="7"/>
  <g filter="url(#grain)">${archiveShelves()}<path d="M336 566 H816 L866 684 H286Z" fill="#21170f" stroke="#8d683a" stroke-width="8"/><path d="M384 590 H768 L798 660 H354Z" fill="#0d1210" stroke="#4e4231" stroke-width="5"/>${lantern(current.lantern)}${blackenedPage(current)}${moth(current)}</g>
  <g data-seal-state="absent" transform="translate(920 622)"><circle r="44" fill="#101713" stroke="#6b5942" stroke-width="5" stroke-dasharray="8 9"/><path d="M-18 -18 L18 18 M18 -18 L-18 18" stroke="#8b3e32" stroke-width="6"/></g><path d="M104 696 H1048" stroke="#846037" stroke-width="15"/>
  </svg>`;
}

function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }

function frameAction(entry) {
  const state = worldState(entry.frame);
  const phase = entry.frame === 0 ? "beginning" : entry.frame === 24 ? "irreversible" : entry.frame === 47 ? "end" : "transition";
  const safeCutId = entry.frame === 0 ? "beginning" : entry.frame === 24 ? "page-blackened" : entry.frame === 47 ? "end" : null;
  return {
    frame: entry.frame,
    event_phase: phase,
    state_id: state,
    pose: entry.frame < 24 ? `unsealed page darkens; stage ${entry.black}` : `blackened page moves to aborted ledge; tear stage ${entry.tear}`,
    action: entry.frame === 24
      ? "Lock the blackened page as the irreversible visible record of the aborted storage event."
      : entry.frame === 47
        ? "Settle the aborted page without erasing failure or claiming commit, GOLD, or lineage."
        : "Replace only the declared page, tear, moth, or lantern layer; never interpolate and never add a commit seal.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeDopeSheet() {
  const referencePath = "web/public/media/scribe-arrives-evidence-v1/still-end.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1", production_status: "ACCEPTED",
    contract_id: "admission-aborted-page-blackened", cue_id: "admission-aborted-page", event_type: "admission.aborted", actor: "scribe-moth", frame_count: 48, fps: 12,
    capture: { method: "authored_cut_paper", camera: "locked copy stand body 01", exposure: "manual fixed exposure", lighting: "registered paper lantern practical" },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "PAGE_UNSEALED" },
      { cut_id: "page-blackened", frame: 24, state_id: "PAGE_BLACKENED" },
      { cut_id: "end", frame: 47, state_id: "ADMISSION_ABORTED" },
    ],
    source_frame_directory: "media/stop-motion/production/admission-aborted-page/frames",
    references: [{ reference_id: "prepared-page-handoff", role: "previsual-identity", path: referencePath, sha256: sha256(referenceBytes), status: "PREVISUAL_ONLY", note: "The PREPARED endpoint registers the page, desk, and scribe identity only; ABORTED production pixels are independently authored." }],
    identity_checklist: [
      "the same one-page silhouette begins visibly unsealed",
      "one three-eye scribe moth recoils while the failure record remains",
      "blackening and the red cut are persistent after the irreversible frame",
      "no commit seal, GOLD status, lineage edge, ancestry mark, or erased failure",
      "locked canvas with original local SVG layers and no interpolated production frames",
    ],
    evidence_mapping: { evidence_view: "admission-receipt", evidence_refs: ["event:admission.aborted", "field:reason"] },
    frame_actions: ADMISSION_ABORTED_FRAME_POSES.map(frameAction),
  };
  const path = resolve(root, "media-production/dope-sheets/admission-aborted.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return path;
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const entry of ADMISSION_ABORTED_FRAME_POSES) {
    const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({ frame: entry.frame, path: `media/stop-motion/production/admission-aborted-page/frames/${filename}`, sha256: sha256(bytes), byte_count: bytes.byteLength });
  }
  const [contactSheet, rendererBytes, dopeSheetBytes] = await Promise.all([readFile(resolve(cueDirectory, "contact-sheet.png")), readFile(scriptPath), readFile(dopeSheetPath)]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1", cue_id: "admission-aborted-page", production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 48 explicit replacement-pose rows rendered locally", external_pixel_sources: [], automated_interpolation: false,
    dimensions: { width: 1152, height: 768 }, frame_count: 48, fps: 12,
    renderer: { path: "scripts/build_admission_aborted_cut_paper_frames.mjs", sha256: sha256(rendererBytes) },
    dope_sheet: { path: "media-production/dope-sheets/admission-aborted.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/admission-aborted-page/contact-sheet.png", sha256: sha256(contactSheet) },
    license: { asset: "Room VI Admission Archive aborted page, scribe moth, drawers, desk, and extinguished lantern", holder: "Wren Research project", terms: "original locally authored project asset; no external pixel sources" }, frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/admission-aborted-page");
  try { await stat(cueDirectory); throw new Error("admission-aborted-page production directory already exists; refuse to overwrite authored source frames"); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  const dopeSheetPath = await writeDopeSheet();
  await mkdir(dirname(cueDirectory), { recursive: true });
  const staging = await mkdtemp(resolve(dirname(cueDirectory), `.${basename(cueDirectory)}-`));
  let published = false;
  try {
    const frameDirectory = resolve(staging, "frames");
    await mkdir(frameDirectory, { recursive: true });
    const thumbnails = [];
    for (const entry of ADMISSION_ABORTED_FRAME_POSES) {
      const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderAdmissionAbortedFrameSvg(entry.frame))).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({ create: { width: 192 * 12, height: 128 * 4, channels: 4, background: "#07100f" } }).composite(thumbnails.map((input, index) => ({ input, left: (index % 12) * 192, top: Math.floor(index / 12) * 128 }))).png({ compressionLevel: 9 }).toBuffer();
    await writeFile(resolve(staging, "contact-sheet.png"), contactSheet, { flag: "wx" });
    const manifest = await sealSourceManifest(staging, dopeSheetPath);
    await rename(staging, cueDirectory); published = true;
    console.log(JSON.stringify(manifest, null, 2));
  } finally { if (!published) await rm(staging, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--check")) {
    if (ADMISSION_ABORTED_FRAME_POSES.length !== 48 || ADMISSION_ABORTED_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) throw new Error("admission-aborted poses must cover frames 0 through 47 exactly once without interpolation");
    console.log("admission-aborted cut-paper renderer ready; 48 explicit replacement poses; failure preserved");
  } else if (process.argv.includes("--render")) await renderProductionCue();
  else { console.error("usage: node scripts/build_admission_aborted_cut_paper_frames.mjs --check | --render"); process.exitCode = 2; }
}
