import type { EvidenceCorpus, SealedEvidenceEnvelope } from "../evidence/types";
import { verifyEvidenceSeal } from "../evidence/verify-seal";
import {
  FeedRequestV1Schema,
  RunBundleV1Schema,
  type FeedRequestV1,
} from "../schemas/forge";
import {
  acceptEvent,
  createVerifiedRunState,
  sealRun,
  type VerifiedRunState,
} from "./reducer";

export interface StatelessRunResponse {
  readonly run_id: string;
  readonly request_digest: string;
  readonly request: FeedRequestV1;
  readonly status: "SEALED";
  readonly events: readonly unknown[];
  readonly bundle: unknown;
  readonly evidence: SealedEvidenceEnvelope;
  readonly download_url: string;
}

export interface VerifiedStatelessRun {
  readonly state: VerifiedRunState;
  readonly evidence: EvidenceCorpus;
  readonly semanticSealEventId: string;
  readonly semanticSealEventHash: string;
  readonly request: FeedRequestV1;
  readonly downloadHref: string;
}

function verifyDownloadUrl(value: string, request: FeedRequestV1, runId: string): string {
  const url = new URL(value, "https://forge.invalid");
  if (url.origin !== "https://forge.invalid" || url.pathname !== "/api/forge_runtime") {
    throw new Error("stateless Forge returned an unsafe download URL");
  }
  if (url.searchParams.get("run_id") !== runId
      || url.searchParams.get("seed") !== String(request.seed)
      || url.searchParams.get("narrative_focus") !== request.narrative_focus
      || url.searchParams.get("download") !== "1") {
    throw new Error("stateless Forge download URL does not match the sealed request");
  }
  return `${url.pathname}${url.search}`;
}

export async function verifyStatelessRun(raw: StatelessRunResponse): Promise<VerifiedStatelessRun> {
  if (raw.status !== "SEALED" || !/^sha256:[0-9a-f]{64}$/.test(raw.run_id)) {
    throw new Error("stateless Forge did not return a sealed run identity");
  }
  if (raw.request_digest !== raw.run_id.slice(7)) {
    throw new Error("stateless Forge request digest does not match its run identity");
  }
  const request = FeedRequestV1Schema.parse(raw.request);
  const bundle = RunBundleV1Schema.parse(raw.bundle);
  if (bundle.run_id !== raw.run_id) {
    throw new Error("stateless Forge bundle does not match its run identity");
  }
  let state = createVerifiedRunState({ runId: raw.run_id, cueMapVersion: 1 });
  for (const event of raw.events) {
    state = await acceptEvent(state, event);
    if (state.lifecycle === "REJECTED") {
      throw new Error(state.rejectionReason ?? "stateless Forge returned an invalid event");
    }
  }
  const verification = await verifyEvidenceSeal(state, bundle, raw.evidence);
  state = sealRun(state, verification);
  if (state.lifecycle !== "SEALED") {
    throw new Error(state.rejectionReason ?? "stateless Forge evidence seal was rejected");
  }
  if (!verification.semanticSealEventId || !verification.semanticSealEventHash) {
    throw new Error("stateless Forge evidence did not expose a verified semantic seal");
  }
  return {
    state,
    evidence: raw.evidence.corpus,
    semanticSealEventId: verification.semanticSealEventId,
    semanticSealEventHash: verification.semanticSealEventHash,
    request,
    downloadHref: verifyDownloadUrl(raw.download_url, request, raw.run_id),
  };
}
