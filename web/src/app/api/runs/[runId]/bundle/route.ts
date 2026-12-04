import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { getRunTransport } from "../../../../../server/run-transport/singleton";
import { pythonProducedBundle } from "../../../../../lib/schemas/fixtures";

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly runId: string }> },
): Promise<Response> {
  const { runId } = await context.params;
  try {
    const download = new URL(request.url).searchParams.get("download") === "1";
    if (download) {
      const archive = runId === pythonProducedBundle.run_id
        ? await referenceArchive(runId)
        : await getRunTransport().archive(runId);
      return new Response(new Uint8Array(archive.bytes), {
        headers: {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${archive.filename}"`,
          "content-length": String(archive.bytes.byteLength),
          "x-forge-archive-sha256": archive.sha256,
        },
      });
    }
    const bundle = runId === pythonProducedBundle.run_id
      ? pythonProducedBundle
      : await getRunTransport().bundle(runId);
    return Response.json(bundle);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "bundle unavailable" }, { status: 409 });
  }
}

async function referenceArchive(runId: string) {
  const bytes = await readFile(join(process.cwd(), "public", "reference", "seed-33-forge-bundle.zip"));
  return {
    bytes,
    filename: `forge-${runId.slice(7, 19)}-bundle.zip`,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
