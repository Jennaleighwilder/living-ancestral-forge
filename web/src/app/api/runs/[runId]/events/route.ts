import { getRunTransport } from "../../../../../server/run-transport/singleton";

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly runId: string }> },
): Promise<Response> {
  const { runId } = await context.params;
  const url = new URL(request.url);
  const seq = url.searchParams.get("seq");
  const head = url.searchParams.get("head");
  if ((seq === null) !== (head === null)) {
    return Response.json({ error: "reconnect requires both seq and head" }, { status: 400 });
  }
  const cursor = seq === null ? null : { seq: Number(seq), headHash: head! };
  try {
    const page = await getRunTransport().events(runId, cursor);
    return Response.json({
      events: page.events,
      status: page.status,
      error: page.error,
      cursor: page.cursor ? { seq: page.cursor.seq, head: page.cursor.headHash } : null,
      rejectedRaw: page.rejectedRaw,
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "event replay failed" }, { status: 409 });
  }
}
