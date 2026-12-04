import { FeedRequestV1Schema } from "../../../lib/schemas/forge";
import { getRunTransport } from "../../../server/run-transport/singleton";

export async function POST(request: Request): Promise<Response> {
  const sessionId = request.headers.get("x-forge-session");
  if (!sessionId) {
    return Response.json({ error: "missing browser session" }, { status: 400 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "request body must be JSON" }, { status: 400 });
  }
  const parsed = FeedRequestV1Schema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "feed request failed validation" }, { status: 400 });
  }
  try {
    const started = await getRunTransport().start(parsed.data, sessionId);
    return Response.json({
      run_id: started.runId,
      request_digest: started.requestDigest,
      status: started.status,
    }, { status: 202 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "run start failed" }, { status: 409 });
  }
}
