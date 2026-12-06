import { z } from "zod";

import { getMurderApiRuntime } from "../../../../server/murder/api-runtime";
import {
  enforceMurderRateLimit,
  murderErrorResponse,
  readBoundedJson,
  requireBrowserSession,
} from "../../../../server/murder/http";

export const runtime = "nodejs";

const CommissionRequestSchema = z.strictObject({
  run_id: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const browserSession = requireBrowserSession(request);
    const runtimeState = await getMurderApiRuntime();
    await enforceMurderRateLimit({ runtime: runtimeState, request, browserSession });
    const input = CommissionRequestSchema.parse(await readBoundedJson(request));
    const binding = await runtimeState.forge.commissioning(input.run_id);
    const sessionId = runtimeState.forge.sessionId(browserSession, input.run_id);
    await runtimeState.authority.commission({
      sessionId,
      runId: input.run_id,
      initialChainHead: binding.initialChainHead,
    });
    const snapshot = await runtimeState.authority.snapshot({ sessionId, runId: input.run_id });
    return Response.json({
      session: snapshot.session,
      receipts: snapshot.receipts,
      sensory_receipts: snapshot.sensoryReceipts,
      verification_key: runtimeState.authority.verificationKey(),
    }, {
      status: 201,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return murderErrorResponse(error);
  }
}
