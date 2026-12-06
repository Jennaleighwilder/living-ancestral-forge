import { createHash } from "node:crypto";

import type {
  MurderConductorEvidenceDecision,
  MurderConductorEvidenceRequest,
  MurderConductorEvidenceVerifier,
} from "./api-runtime";

const DIGEST = /^sha256:([0-9a-f]{64})$/;
const PART_TYPE = "application/vnd.wrentech.wren-gift-part";
const MAX_PARTS = 32;
const MAX_PART_BYTES = 4_000_000;
const MAX_TOTAL_BYTES = MAX_PARTS * MAX_PART_BYTES;
const INVALID: MurderConductorEvidenceDecision = {
  mirrorDossierValid: false,
  giftManifestValid: false,
  forgeBundleSha256: null,
};

function headerDigest(response: Response, name: string): string | null {
  return DIGEST.exec(response.headers.get(name) ?? "")?.[1] ?? null;
}

function headerInteger(response: Response, name: string, minimum: number, maximum: number): number | null {
  const raw = response.headers.get(name) ?? "";
  if (!/^(?:0|[1-9][0-9]*)$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : null;
}

interface PartContract {
  readonly archiveSha256: string;
  readonly dossierSha256: string;
  readonly giftRootSha256: string;
  readonly forgeBundleSha256: string;
  readonly partCount: number;
  readonly totalBytes: number;
}

function contract(response: Response): PartContract | null {
  const archiveSha256 = headerDigest(response, "x-wren-gift-sha256");
  const dossierSha256 = headerDigest(response, "x-mirror-dossier-sha256");
  const giftRootSha256 = headerDigest(response, "x-wren-gift-root");
  const forgeBundleSha256 = headerDigest(response, "x-forge-bundle-sha256");
  const partCount = headerInteger(response, "x-wren-gift-part-count", 1, MAX_PARTS);
  const totalBytes = headerInteger(response, "x-wren-gift-total-bytes", 1, MAX_TOTAL_BYTES);
  return archiveSha256 && dossierSha256 && giftRootSha256 && forgeBundleSha256
    && partCount !== null && totalBytes !== null
    ? { archiveSha256, dossierSha256, giftRootSha256, forgeBundleSha256, partCount, totalBytes }
    : null;
}

function sameContract(left: PartContract, right: PartContract): boolean {
  return left.archiveSha256 === right.archiveSha256
    && left.dossierSha256 === right.dossierSha256
    && left.giftRootSha256 === right.giftRootSha256
    && left.forgeBundleSha256 === right.forgeBundleSha256
    && left.partCount === right.partCount
    && left.totalBytes === right.totalBytes;
}

export class MirrorEvidenceVerifier implements MurderConductorEvidenceVerifier {
  constructor(private readonly options: Readonly<{
    origin: string;
    fetcher?: typeof fetch;
  }>) {
    const origin = new URL(options.origin);
    if (origin.protocol !== "https:" || origin.origin !== options.origin) {
      throw new TypeError("Mirror evidence origin must be an HTTPS origin without a path");
    }
  }

  async verify(request: MurderConductorEvidenceRequest): Promise<MurderConductorEvidenceDecision> {
    const fetcher = this.options.fetcher ?? fetch;
    const body = JSON.stringify(request.mirrorPreseal);
    const digest = createHash("sha256");
    let observedBytes = 0;
    let expected: PartContract | null = null;
    for (let index = 0; index < (expected?.partCount ?? 1); index += 1) {
      const response = await fetcher(`${this.options.origin}/api/mirror_runtime`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-wren-gift-part": String(index),
        },
        body,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Mirror evidence engine returned ${response.status}`);
      if (response.headers.get("content-type")?.split(";", 1)[0] !== PART_TYPE) return INVALID;
      const observed = contract(response);
      if (!observed || (expected && !sameContract(expected, observed))) return INVALID;
      expected ??= observed;
      if (headerInteger(response, "x-wren-gift-part-index", 0, expected.partCount - 1) !== index) return INVALID;
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_PART_BYTES) return INVALID;
      if (headerDigest(response, "x-wren-gift-part-sha256") !== createHash("sha256").update(bytes).digest("hex")) return INVALID;
      observedBytes += bytes.byteLength;
      if (observedBytes > expected.totalBytes) return INVALID;
      digest.update(bytes);
    }
    if (!expected
      || observedBytes !== expected.totalBytes
      || digest.digest("hex") !== expected.archiveSha256
      || expected.dossierSha256 !== request.mirrorDossierSha256
      || expected.giftRootSha256 !== request.giftManifestSha256) {
      return INVALID;
    }
    return {
      mirrorDossierValid: true,
      giftManifestValid: true,
      forgeBundleSha256: expected.forgeBundleSha256,
    };
  }
}
