import { createHash } from "node:crypto";

const DIGEST = /^sha256:([0-9a-f]{64})$/;
const FILENAME = /^attachment; filename="([A-Za-z0-9._-]+\.wren-gift)"$/;
const PART_TYPE = "application/vnd.wrentech.wren-gift-part";
const MAX_PARTS = 64;
const MAX_PART_BYTES = 4_000_000;
const MAX_TOTAL_BYTES = MAX_PARTS * MAX_PART_BYTES;

interface FinalGiftContract {
  readonly archiveSha256: string;
  readonly giftRootSha256: string;
  readonly mirrorDossierSha256: string;
  readonly parentArchiveSha256: string;
  readonly parentGiftRootSha256: string;
  readonly murderCapsuleSha256: string;
  readonly filename: string;
  readonly partCount: number;
  readonly totalBytes: number;
}

export interface CompiledFinalGift extends FinalGiftContract {
  readonly bytes: Uint8Array;
}

function headerDigest(response: Response, name: string): string | null {
  return DIGEST.exec(response.headers.get(name) ?? "")?.[1] ?? null;
}

function headerInteger(response: Response, name: string, minimum: number, maximum: number): number | null {
  const raw = response.headers.get(name) ?? "";
  if (!/^(?:0|[1-9][0-9]*)$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : null;
}

function responseContract(response: Response): FinalGiftContract | null {
  const archiveSha256 = headerDigest(response, "x-wren-gift-sha256");
  const giftRootSha256 = headerDigest(response, "x-wren-gift-root");
  const mirrorDossierSha256 = headerDigest(response, "x-mirror-dossier-sha256");
  const parentArchiveSha256 = headerDigest(response, "x-parent-wren-gift-sha256");
  const parentGiftRootSha256 = headerDigest(response, "x-parent-wren-gift-root");
  const murderCapsuleSha256 = headerDigest(response, "x-murder-capsule-sha256");
  const filename = FILENAME.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? null;
  const partCount = headerInteger(response, "x-wren-gift-part-count", 1, MAX_PARTS);
  const totalBytes = headerInteger(response, "x-wren-gift-total-bytes", 1, MAX_TOTAL_BYTES);
  if (response.headers.get("x-wren-gift-generation") !== "1"
    || !archiveSha256
    || !giftRootSha256
    || !mirrorDossierSha256
    || !parentArchiveSha256
    || !parentGiftRootSha256
    || !murderCapsuleSha256
    || !filename
    || partCount === null
    || totalBytes === null) {
    return null;
  }
  return {
    archiveSha256,
    giftRootSha256,
    mirrorDossierSha256,
    parentArchiveSha256,
    parentGiftRootSha256,
    murderCapsuleSha256,
    filename,
    partCount,
    totalBytes,
  };
}

function sameContract(left: FinalGiftContract, right: FinalGiftContract): boolean {
  return Object.keys(left).every((key) => (
    left[key as keyof FinalGiftContract] === right[key as keyof FinalGiftContract]
  ));
}

export class FinalGiftCompiler {
  constructor(private readonly options: Readonly<{ origin: string; fetcher?: typeof fetch }>) {
    const origin = new URL(options.origin);
    if (origin.protocol !== "https:" || origin.origin !== options.origin) {
      throw new TypeError("Final gift origin must be an HTTPS origin without a path");
    }
  }

  async compile(request: unknown): Promise<CompiledFinalGift> {
    const fetcher = this.options.fetcher ?? fetch;
    const body = JSON.stringify(request);
    const chunks: Uint8Array[] = [];
    const digest = createHash("sha256");
    let observedBytes = 0;
    let expected: FinalGiftContract | null = null;
    for (let index = 0; index < (expected?.partCount ?? 1); index += 1) {
      const response = await fetcher(`${this.options.origin}/api/mirror_final`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-wren-gift-part": String(index),
        },
        body,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Final gift engine returned ${response.status}`);
      if (response.headers.get("content-type")?.split(";", 1)[0] !== PART_TYPE) {
        throw new Error("Final gift engine returned an invalid content type");
      }
      const observed = responseContract(response);
      if (!observed || (expected && !sameContract(expected, observed))) {
        throw new Error("Final gift engine changed the artifact contract between parts");
      }
      expected ??= observed;
      if (headerInteger(response, "x-wren-gift-part-index", 0, expected.partCount - 1) !== index) {
        throw new Error("Final gift engine returned an invalid part index");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_PART_BYTES) {
        throw new Error("Final gift engine returned a part outside the size contract");
      }
      if (headerDigest(response, "x-wren-gift-part-sha256") !== createHash("sha256").update(bytes).digest("hex")) {
        throw new Error("Final gift part digest did not verify");
      }
      observedBytes += bytes.byteLength;
      if (observedBytes > expected.totalBytes) throw new Error("Final gift exceeded its declared size");
      digest.update(bytes);
      chunks.push(bytes);
    }
    if (!expected || observedBytes !== expected.totalBytes || digest.digest("hex") !== expected.archiveSha256) {
      throw new Error("Final gift archive digest did not verify");
    }
    const bytes = new Uint8Array(observedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ...expected, bytes };
  }
}
