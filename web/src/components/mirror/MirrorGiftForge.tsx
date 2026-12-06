"use client";

import { useEffect, useMemo, useState } from "react";

import type { MirrorSessionAnswers } from "../../lib/mirror/session";
import type { FeedRequestV1 } from "../../lib/schemas/forge";
import { ROOMS } from "../room/room-contracts";

interface MirrorReflectionView {
  readonly room: number;
  readonly openingQuote: string;
  readonly surfaceTruth: string;
  readonly sensoryMetaphor: string;
  readonly hiddenCost: string;
  readonly riskIfUnchanged: string;
}

interface MirrorReflectionBatchView {
  readonly schema: "chimera_foundry.mirror_reflection_batch/v1";
  readonly runId: string;
  readonly eventChainHead: string;
  readonly batchDigest: string;
  readonly reflections: readonly MirrorReflectionView[];
  readonly [key: string]: unknown;
}

interface GiftAssemblyContract {
  readonly filename: string;
  readonly digest: string;
  readonly root: string;
  readonly dossierDigest: string;
  readonly partCount: number;
  readonly totalBytes: number;
}

export interface MirrorPresealEvidence {
  readonly request: {
    readonly seed: number;
    readonly narrative_focus: FeedRequestV1["narrative_focus"];
    readonly run_id: string;
    readonly observations: readonly unknown[];
    readonly reflection_batch: MirrorReflectionBatchView;
    readonly human_subject_token: string;
    readonly consent: {
      readonly displayed_before_capture: boolean;
      readonly verbatim_export_authorized: boolean;
      readonly derived_export_authorized: boolean;
      readonly ai_handoff_authorized: boolean;
    };
  };
  readonly mirrorDossierSha256: string;
  readonly giftManifestSha256: string;
  readonly archiveSha256: string;
}

interface VerifiedGiftPart {
  readonly contract: GiftAssemblyContract;
  readonly bytes: Uint8Array;
}

const GIFT_PART_TYPE = "application/vnd.wrentech.wren-gift-part";
const GIFT_ARCHIVE_TYPE = "application/vnd.wrentech.wren-gift+zip";
const SHA256_RECEIPT = /^sha256:[0-9a-f]{64}$/u;
const MAX_GIFT_PART_BYTES = 4_000_000;
const MAX_GIFT_PARTS = 32;
const MAX_GIFT_BYTES = MAX_GIFT_PART_BYTES * MAX_GIFT_PARTS;

function validatedBatch(value: unknown, runId: string, eventChainHead: string): MirrorReflectionBatchView {
  if (!value || typeof value !== "object") throw new TypeError("Mirror reflection response is not an object");
  const batch = value as Record<string, unknown>;
  if (batch.schema !== "chimera_foundry.mirror_reflection_batch/v1"
    || batch.runId !== runId
    || batch.eventChainHead !== eventChainHead
    || typeof batch.batchDigest !== "string"
    || !/^sha256:[0-9a-f]{64}$/u.test(batch.batchDigest)
    || !Array.isArray(batch.reflections)
    || batch.reflections.length !== 7) {
    throw new TypeError("Mirror reflection response does not match the sealed seven-room run");
  }
  batch.reflections.forEach((value, index) => {
    if (!value || typeof value !== "object") throw new TypeError(`Mirror reflection ${index + 1} is invalid`);
    const reflection = value as Record<string, unknown>;
    if (reflection.room !== index + 1
      || typeof reflection.openingQuote !== "string"
      || typeof reflection.surfaceTruth !== "string"
      || typeof reflection.sensoryMetaphor !== "string"
      || typeof reflection.hiddenCost !== "string"
      || typeof reflection.riskIfUnchanged !== "string") {
      throw new TypeError(`Mirror reflection ${index + 1} is invalid`);
    }
  });
  return value as MirrorReflectionBatchView;
}

async function jsonResponse(response: Response): Promise<unknown> {
  const body = await response.json() as { error?: string };
  if (!response.ok) throw new Error(body.error ?? `request failed with ${response.status}`);
  return body;
}

async function subjectToken(): Promise<string> {
  const opaque = `mirror-human:${crypto.randomUUID()}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(opaque));
  return `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function attachmentFilename(response: Response): string {
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="([A-Za-z0-9._-]+\.wren-gift)"/u.exec(disposition);
  if (!match) throw new TypeError("Mirror gift response has no safe artifact filename");
  return match[1];
}

function requiredDigest(response: Response, name: string): string {
  const value = response.headers.get(name) ?? "";
  if (!SHA256_RECEIPT.test(value)) throw new TypeError(`Mirror gift response has no valid ${name} receipt`);
  return value;
}

function requiredInteger(response: Response, name: string, minimum: number, maximum: number): number {
  const value = response.headers.get(name) ?? "";
  if (!/^(?:0|[1-9][0-9]*)$/u.test(value)) throw new TypeError(`Mirror gift response has no valid ${name}`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new TypeError(`Mirror gift response has an out-of-range ${name}`);
  }
  return parsed;
}

function ownedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

async function sha256Receipt(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", ownedArrayBuffer(bytes));
  return `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function giftRequestError(response: Response): Promise<Error> {
  try {
    const body = await response.json() as { error?: string };
    return new Error(body.error ?? `Mirror gift request failed with ${response.status}`);
  } catch {
    return new Error(`Mirror gift request failed with ${response.status}`);
  }
}

async function verifiedGiftPart(
  response: Response,
  expectedIndex: number,
  expectedContract?: GiftAssemblyContract,
): Promise<VerifiedGiftPart> {
  if (!response.ok) throw await giftRequestError(response);
  if (response.headers.get("content-type")?.split(";", 1)[0] !== GIFT_PART_TYPE) {
    throw new TypeError("Mirror gift response has the wrong artifact part type");
  }

  const index = requiredInteger(response, "x-wren-gift-part-index", 0, MAX_GIFT_PARTS - 1);
  const partCount = requiredInteger(response, "x-wren-gift-part-count", 1, MAX_GIFT_PARTS);
  const totalBytes = requiredInteger(response, "x-wren-gift-total-bytes", 1, MAX_GIFT_BYTES);
  if (index !== expectedIndex || index >= partCount) throw new TypeError("Mirror gift response returned the wrong numbered part");

  const contract: GiftAssemblyContract = {
    filename: attachmentFilename(response),
    digest: requiredDigest(response, "x-wren-gift-sha256"),
    root: requiredDigest(response, "x-wren-gift-root"),
    dossierDigest: requiredDigest(response, "x-mirror-dossier-sha256"),
    partCount,
    totalBytes,
  };
  if (expectedContract && (
    contract.filename !== expectedContract.filename
    || contract.digest !== expectedContract.digest
    || contract.root !== expectedContract.root
    || contract.dossierDigest !== expectedContract.dossierDigest
    || contract.partCount !== expectedContract.partCount
    || contract.totalBytes !== expectedContract.totalBytes
  )) {
    throw new TypeError("Mirror gift parts do not describe one identical sealed artifact");
  }

  const expectedPartDigest = requiredDigest(response, "x-wren-gift-part-sha256");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_GIFT_PART_BYTES) {
    throw new TypeError("Mirror gift response part has an invalid byte length");
  }
  if (await sha256Receipt(bytes) !== expectedPartDigest) {
    throw new TypeError(`Mirror gift part ${index} failed its SHA-256 receipt`);
  }
  return { contract, bytes };
}

function joinGiftParts(parts: readonly Uint8Array[], totalBytes: number): Uint8Array {
  const joined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of parts) {
    if (offset + part.byteLength > totalBytes) throw new TypeError("Mirror gift parts exceed the declared artifact length");
    joined.set(part, offset);
    offset += part.byteLength;
  }
  if (offset !== totalBytes) throw new TypeError("Mirror gift parts do not match the declared artifact length");
  return joined;
}

export function MirrorGiftForge({
  runId,
  eventChainHead,
  request,
  answers,
  captureAuthorized,
  onPresealReady,
}: Readonly<{
  runId: string;
  eventChainHead: string;
  request: FeedRequestV1;
  answers: MirrorSessionAnswers;
  captureAuthorized: boolean;
  onPresealReady?: (evidence: MirrorPresealEvidence) => void;
}>) {
  const observations = useMemo(() => ROOMS.map((room) => answers[room.number]), [answers]);
  const complete = observations.every(Boolean);
  const [verbatimAuthorized, setVerbatimAuthorized] = useState(false);
  const [derivedAuthorized, setDerivedAuthorized] = useState(false);
  const [handoffAuthorized, setHandoffAuthorized] = useState(false);
  const [batch, setBatch] = useState<MirrorReflectionBatchView | null>(null);
  const [status, setStatus] = useState<"READY" | "REFLECTING" | "REVIEW" | "SEALING" | "SEALED" | "ERROR">("READY");
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState<{ href: string; filename: string; digest: string } | null>(null);

  useEffect(() => () => {
    if (download) URL.revokeObjectURL(download.href);
  }, [download]);

  if (!captureAuthorized || !complete) {
    return <p role="status">The Mirror gift remains withheld until capture is authorized and all seven room answers are bound.</p>;
  }

  const generateReflections = async () => {
    setStatus("REFLECTING");
    setError(null);
    try {
      const response = await fetch("/api/mirror/reflections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId, eventChainHead, observations }),
      });
      const generated = validatedBatch(await jsonResponse(response), runId, eventChainHead);
      setBatch(generated);
      setStatus("REVIEW");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Mirror reflections could not be validated");
      setStatus("ERROR");
    }
  };

  const sealGift = async () => {
    if (!batch) return;
    setStatus("SEALING");
    setError(null);
    try {
      const presealRequest: MirrorPresealEvidence["request"] = {
        seed: request.seed,
        narrative_focus: request.narrative_focus,
        run_id: runId,
        observations,
        reflection_batch: batch,
        human_subject_token: await subjectToken(),
        consent: {
          displayed_before_capture: captureAuthorized,
          verbatim_export_authorized: verbatimAuthorized,
          derived_export_authorized: derivedAuthorized,
          ai_handoff_authorized: handoffAuthorized,
        },
      };
      const body = JSON.stringify(presealRequest);
      const requestPart = (index: number) => fetch("/api/mirror_runtime", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-wren-gift-part": String(index),
        },
        body,
      });

      const first = await verifiedGiftPart(await requestPart(0), 0);
      const parts: Uint8Array[] = [first.bytes];
      for (let index = 1; index < first.contract.partCount; index += 1) {
        const part = await verifiedGiftPart(await requestPart(index), index, first.contract);
        parts.push(part.bytes);
      }
      const giftBytes = joinGiftParts(parts, first.contract.totalBytes);
      if (await sha256Receipt(giftBytes) !== first.contract.digest) {
        throw new TypeError("Reassembled Mirror gift failed its final SHA-256 receipt");
      }
      onPresealReady?.({
        request: presealRequest,
        mirrorDossierSha256: first.contract.dossierDigest.slice("sha256:".length),
        giftManifestSha256: first.contract.root.slice("sha256:".length),
        archiveSha256: first.contract.digest.slice("sha256:".length),
      });
      const blob = new Blob([ownedArrayBuffer(giftBytes)], { type: GIFT_ARCHIVE_TYPE });
      const next = {
        href: URL.createObjectURL(blob),
        filename: first.contract.filename,
        digest: first.contract.digest,
      };
      setDownload((current) => {
        if (current) URL.revokeObjectURL(current.href);
        return next;
      });
      setStatus("SEALED");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Mirror gift could not be sealed");
      setStatus("ERROR");
    }
  };

  return (
    <section className="mirror-gift-forge" aria-labelledby="mirror-gift-title">
      <header>
        <p>ROOM VII · PORTABLE GIFT FORGE</p>
        <h2 id="mirror-gift-title">The Mirror dossier belongs to this run.</h2>
        <p>The Forge proof stays unchanged. These controls decide whether your verbatim and derived Mirror record may enter a portable handoff.</p>
      </header>
      {!batch ? (
        <fieldset disabled={status === "REFLECTING"}>
          <legend>Approve the reflection pass</legend>
          <label>
            <input type="checkbox" checked={verbatimAuthorized} onChange={(event) => setVerbatimAuthorized(event.target.checked)} />
            Include my seven verbatim answers
          </label>
          <label>
            <input type="checkbox" checked={derivedAuthorized} onChange={(event) => setDerivedAuthorized(event.target.checked)} />
            Include the seven derived Mirror reflections
          </label>
          <button type="button" disabled={!verbatimAuthorized || !derivedAuthorized || status === "REFLECTING"} onClick={() => void generateReflections()}>
            {status === "REFLECTING" ? "Generating the seven-room read…" : "Generate seven Mirror reflections"}
          </button>
        </fieldset>
      ) : (
        <>
          <section className="mirror-reflection-review" aria-labelledby="mirror-review-title">
            <h3 id="mirror-review-title">Seven-room Mirror read</h3>
            <ol>{batch.reflections.map((reflection) => (
              <li key={reflection.room}>
                <h4>Room {reflection.room}</h4>
                <blockquote>{reflection.openingQuote}</blockquote>
                <p><strong>Surface truth:</strong> {reflection.surfaceTruth}</p>
                <p><strong>Sensory read:</strong> {reflection.sensoryMetaphor}</p>
                <p><strong>Hidden cost:</strong> {reflection.hiddenCost}</p>
                <p><strong>Risk if unchanged:</strong> {reflection.riskIfUnchanged}</p>
              </li>
            ))}</ol>
          </section>
          <fieldset disabled={status === "SEALING" || status === "SEALED"}>
            <legend>Separate final handoff approval</legend>
            <label>
              <input type="checkbox" checked={handoffAuthorized} onChange={(event) => setHandoffAuthorized(event.target.checked)} />
              Authorize this dossier for AI-to-AI handoff
            </label>
            <button type="button" disabled={!handoffAuthorized || status === "SEALING" || status === "SEALED"} onClick={() => void sealGift()}>
              {status === "SEALING" ? "Sealing the descendant artifact…" : "Seal descendant-only .wren-gift"}
            </button>
          </fieldset>
        </>
      )}
      {error ? <p role="alert">{error}</p> : null}
      {download ? (
        <div className="mirror-gift-download" role="status">
          <a href={download.href} download={download.filename}>Download .wren-gift</a>
          <code>{download.digest}</code>
        </div>
      ) : null}
    </section>
  );
}
