import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";

function isStrictlyWithin(parent, candidate) {
  return candidate.startsWith(`${parent}${sep}`);
}

export async function validateSourceFrameCustody({ root, declaredDirectory, sourceFrames }) {
  const errors = [];
  const rootPath = resolve(root);
  const directoryPath = resolve(rootPath, declaredDirectory);
  if (!isStrictlyWithin(rootPath, directoryPath)) {
    return [`declared production directory escapes repository root: ${declaredDirectory}`];
  }
  let realRoot;
  let realDirectory;
  try {
    [realRoot, realDirectory] = await Promise.all([realpath(rootPath), realpath(directoryPath)]);
  } catch {
    return [`declared production directory is absent: ${declaredDirectory}`];
  }
  if (!isStrictlyWithin(realRoot, realDirectory)) {
    return [`declared production directory resolves outside repository root: ${declaredDirectory}`];
  }
  if (realDirectory !== resolve(realRoot, declaredDirectory)) {
    return [`declared production directory must not traverse symbolic links: ${declaredDirectory}`];
  }
  for (const frame of sourceFrames) {
    const framePath = resolve(rootPath, frame.path);
    if (!isStrictlyWithin(directoryPath, framePath)) {
      errors.push(`${frame.path} is outside declared production directory ${declaredDirectory}`);
      continue;
    }
    try {
      const info = await lstat(framePath);
      if (info.isSymbolicLink()) {
        errors.push(`${frame.path} must not be a symbolic link`);
        continue;
      }
      if (!info.isFile()) {
        errors.push(`${frame.path} must be a regular source-frame file`);
        continue;
      }
      const realFrame = await realpath(framePath);
      const expectedRealFrame = resolve(realDirectory, relative(directoryPath, framePath));
      if (!isStrictlyWithin(realDirectory, realFrame) || realFrame !== expectedRealFrame) {
        errors.push(`${frame.path} resolves outside declared production directory ${declaredDirectory}`);
      }
    } catch (error) {
      errors.push(`${frame.path} cannot be inspected: ${error?.message ?? "unknown filesystem error"}`);
    }
  }
  return errors;
}

export function validateCapturePacketSet(packets) {
  const errors = [];
  for (const field of ["path", "cue_id", "contract_id"]) {
    const seen = new Set();
    for (const packet of packets) {
      const value = field === "path" ? packet.path : packet.sheet?.[field];
      if (seen.has(value)) errors.push(`duplicate ${field} ${value}`);
      else seen.add(value);
    }
  }
  return errors;
}

export function validateReceiptPacketBinding(receipt, packets, { requireAccepted = true } = {}) {
  const errors = [];
  const packet = packets.find((candidate) => candidate.path === receipt.dope_sheet?.path);
  if (!packet) return ["exact receipted capture packet is absent"];
  if (packet.sha256 !== receipt.dope_sheet.sha256) errors.push("capture-packet bytes do not match the receipt hash");
  if (packet.sheet?.cue_id !== receipt.cue_id) errors.push("capture-packet cue does not match the receipt");
  if (packet.sheet?.contract_id !== receipt.contract_id) errors.push("capture-packet contract does not match the receipt");
  if (requireAccepted && packet.sheet?.production_status !== "ACCEPTED") {
    errors.push("exact receipted capture packet is not accepted");
  }
  return errors;
}

export async function validatePresentationFilmReceipt({ root, receipt }) {
  const errors = [];
  if (receipt?.schema !== "living_ancestral_forge_presentation_film_receipt/v1") {
    errors.push("presentation-film receipt schema mismatch");
  }
  if (receipt?.presentation_only !== true) errors.push("presentation film must be presentation only");
  if (receipt?.evidence_authority !== false) errors.push("presentation film must not claim evidence authority");
  if (receipt?.export?.audio_streams !== 0) errors.push("presentation-film export must be silent");
  if (!Array.isArray(receipt?.raw_outputs) || !receipt.raw_outputs.some((output) => output?.accepted === true)) {
    errors.push("presentation-film receipt needs one accepted raw output");
  }

  const entries = [
    ["source plate", receipt?.source_plate],
    ...(receipt?.raw_outputs ?? []).map((output, index) => [`raw output ${index}`, output]),
    ["export", receipt?.export],
    ["poster", receipt?.poster],
  ];
  const rootPath = resolve(root);
  for (const [label, entry] of entries) {
    if (!entry || typeof entry.path !== "string" || !/^[0-9a-f]{64}$/.test(entry.sha256 ?? "")) {
      errors.push(`${label} needs a path and SHA-256 hash`);
      continue;
    }
    const candidate = resolve(rootPath, entry.path);
    if (!isStrictlyWithin(rootPath, candidate)) {
      errors.push(`${label} path escapes repository root`);
      continue;
    }
    try {
      const info = await lstat(candidate);
      if (!info.isFile() || info.isSymbolicLink()) {
        errors.push(`${label} must be a regular non-symlink file`);
        continue;
      }
      const digest = createHash("sha256").update(await readFile(candidate)).digest("hex");
      if (digest !== entry.sha256) errors.push(`${label} hash differs from its receipt`);
    } catch (error) {
      errors.push(`${label} cannot be inspected: ${error?.message ?? "unknown filesystem error"}`);
    }
  }
  return errors;
}
