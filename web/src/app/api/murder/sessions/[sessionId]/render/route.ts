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
const AssetClaimSchema = z.strictObject({
  asset_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  sha256: DigestSchema,
});
const RenderRequestSchema = z.strictObject({
  run_id: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  authority_receipt_id: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  source_event: z.strictObject({
    event_id: z.string().regex(/^sha256:[0-9a-f]{64}$/),
    event_type: z.string().min(1).max(128),
  }),
  cue_state: z.enum(["ADMITTED", "SCAR", "LOCKJAW", "RECOVERY", "SILENCE", "DISCORD", "HARMONY"]),
  cue_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  audio_assets: z.array(AssetClaimSchema).max(32),
  video_assets: z.array(AssetClaimSchema).max(8),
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
    const input = RenderRequestSchema.parse(await readBoundedJson(request));
    if (sessionId !== runtimeState.forge.sessionId(browserSession, input.run_id)) {
      throw new MurderHttpError(409, "Murder sensory render is not bound to this Forge browser run");
    }
    const result = await runtimeState.authority.render({
      sessionId,
      runId: input.run_id,
      authorityReceiptId: input.authority_receipt_id,
      sourceEvent: input.source_event,
      cueState: input.cue_state,
      cueId: input.cue_id,
      audioAssets: input.audio_assets,
      videoAssets: input.video_assets,
    });
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return murderErrorResponse(error);
  }
}
