import { MurderAttemptSchema } from "../../../../../../lib/murder/contracts";
import { getMurderApiRuntime } from "../../../../../../server/murder/api-runtime";
import {
  enforceMurderRateLimit,
  MurderHttpError,
  murderErrorResponse,
  readBoundedJson,
  requireBrowserSession,
} from "../../../../../../server/murder/http";
import { z } from "zod";

export const runtime = "nodejs";

const AttemptRequestSchema = z.strictObject({
  sentence: z.string().min(1).max(4_096),
  attempt: MurderAttemptSchema,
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
    const input = AttemptRequestSchema.parse(await readBoundedJson(request));
    if (sessionId !== input.attempt.session_id) {
      throw new MurderHttpError(409, "Murder path does not match the submitted session");
    }
    if (sessionId !== runtimeState.forge.sessionId(browserSession, input.attempt.run_id)) {
      throw new MurderHttpError(409, "Murder session is not bound to this Forge browser run");
    }
    const decision = await runtimeState.forge.bindAttempt({
      attempt: input.attempt,
      sentence: input.sentence,
      transformAll: (sentence) => runtimeState.authority.transformAll(sentence),
    });
    const result = await runtimeState.authority.attempt(input.attempt, decision);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return murderErrorResponse(error);
  }
}
