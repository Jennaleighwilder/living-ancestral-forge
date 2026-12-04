import { getRunTransport } from "../../../../../server/run-transport/singleton";
import { pythonProducedEvidenceEnvelope, pythonProducedEvents } from "../../../../../lib/schemas/fixtures";

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly runId: string }> },
): Promise<Response> {
  const { runId } = await context.params;
  try {
    return Response.json(
      runId === pythonProducedEvents[0].run_id
        ? pythonProducedEvidenceEnvelope
        : await getRunTransport().evidence(runId),
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "run evidence unavailable" },
      { status: 409 },
    );
  }
}
