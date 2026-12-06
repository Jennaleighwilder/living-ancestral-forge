import { z } from "zod";

import { getMurderApiRuntime } from "../../../../../../server/murder/api-runtime";
import {
  enforceMurderRateLimit,
  MurderHttpError,
  murderErrorResponse,
  readBoundedJson,
  requireBrowserSession,
} from "../../../../../../server/murder/http";

export const runtime = "nodejs";

const DigestSchema = z.string().regex(/^[0-9a-f]{64}$/);
const Sha256IdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const ConductorRequestSchema = z.strictObject({
  run_id: Sha256IdSchema,
  sentence: z.string().min(1).max(4_096),
  prior_chain_head: DigestSchema,
  room_receipt_ids: z.array(Sha256IdSchema).length(6),
  mirror_dossier_sha256: DigestSchema,
  gift_manifest_sha256: DigestSchema,
  mirror_preseal: z.strictObject({
    seed: z.number().int().min(0).max(4_294_967_295),
    narrative_focus: z.enum(["fixed", "random", "lineage"]),
    run_id: Sha256IdSchema,
    observations: z.array(z.unknown()).length(7),
    reflection_batch: z.record(z.string(), z.unknown()),
    human_subject_token: Sha256IdSchema,
    consent: z.strictObject({
      displayed_before_capture: z.boolean(),
      verbatim_export_authorized: z.boolean(),
      derived_export_authorized: z.boolean(),
      ai_handoff_authorized: z.boolean(),
    }),
  }),
});

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly sessionId: string }> },
): Promise<Response> {
  try {
    const browserSession = requireBrowserSession(request);
    const runtimeState = await getMurderApiRuntime();
    await enforceMurderRateLimit({ runtime: runtimeState, request, browserSession });
    const { sessionId } = await context.params;
    const input = ConductorRequestSchema.parse(await readBoundedJson(request, 1_500_000));
    if (sessionId !== runtimeState.forge.sessionId(browserSession, input.run_id)) {
      throw new MurderHttpError(409, "Murder Conductor is not bound to this Forge browser run");
    }
    const binding = await runtimeState.forge.bindConductor({
      runId: input.run_id,
      sentence: input.sentence,
      transformAll: (sentence) => runtimeState.authority.transformAll(sentence),
    });
    const evidence = await runtimeState.conductorVerifier.verify({
      runId: input.run_id,
      roomReceiptIds: input.room_receipt_ids,
      mirrorDossierSha256: input.mirror_dossier_sha256,
      giftManifestSha256: input.gift_manifest_sha256,
      mirrorPreseal: input.mirror_preseal,
    });
    if (!evidence.forgeBundleSha256) {
      throw new MurderHttpError(409, "Murder Conductor could not bind the exact Forge archive carried by the preseal");
    }
    const result = await runtimeState.authority.conduct({
      sessionId,
      runId: input.run_id,
      priorChainHead: input.prior_chain_head,
      gate33Output: binding.gate33Output,
      inputSha256: binding.inputSha256,
      proofLayersValid: true,
      mirrorDossierValid: evidence.mirrorDossierValid,
      giftManifestValid: evidence.giftManifestValid,
      roomReceiptIds: input.room_receipt_ids,
      tumblerTranscriptSha256: binding.tumblerTranscriptSha256,
      forgeBundleSha256: evidence.forgeBundleSha256,
      mirrorDossierSha256: input.mirror_dossier_sha256,
      proofLayerSha256: binding.proofLayerSha256,
      giftManifestSha256: input.gift_manifest_sha256,
      forgeReplayChecksum: binding.forgeReplayChecksum,
      forgeEventChainHead: binding.forgeEventChainHead,
    });
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return murderErrorResponse(error);
  }
}
