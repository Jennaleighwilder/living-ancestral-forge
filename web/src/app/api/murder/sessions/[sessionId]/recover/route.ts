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

const RecoveryRequestSchema = z.strictObject({
  run_id: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  prior_chain_head: z.string().regex(/^[0-9a-f]{64}$/),
  pattern: z.tuple([z.literal("C"), z.literal("E"), z.literal("G")]),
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
    const input = RecoveryRequestSchema.parse(await readBoundedJson(request));
    if (sessionId !== runtimeState.forge.sessionId(browserSession, input.run_id)) {
      throw new MurderHttpError(409, "Murder recovery is not bound to this Forge browser run");
    }
    const result = await runtimeState.authority.recover({
      sessionId,
      runId: input.run_id,
      priorChainHead: input.prior_chain_head,
      pattern: input.pattern,
    });
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return murderErrorResponse(error);
  }
}
