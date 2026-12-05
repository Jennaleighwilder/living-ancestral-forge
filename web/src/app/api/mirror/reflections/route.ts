import { ZodError } from "zod";

import {
  generateMirrorReflectionBatch,
  MirrorReflectionRequestSchema,
  type MirrorReflectionRequest,
} from "../../../../server/mirror/reflection-engine";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_REQUEST_BYTES = 800_000;

type ReflectionGenerator = (request: MirrorReflectionRequest) => Promise<unknown>;

export function createMirrorReflectionPost(generate: ReflectionGenerator = generateMirrorReflectionBatch) {
  return async function POST(request: Request): Promise<Response> {
    try {
      if (request.headers.get("content-type")?.split(";", 1)[0] !== "application/json") {
        return Response.json({ error: "Mirror reflection request must be JSON" }, { status: 415 });
      }
      const declaredLength = Number(request.headers.get("content-length") ?? 0);
      if (declaredLength > MAX_REQUEST_BYTES) {
        return Response.json({ error: "Mirror reflection request is too large" }, { status: 413 });
      }
      const text = await request.text();
      if (new TextEncoder().encode(text).byteLength > MAX_REQUEST_BYTES) {
        return Response.json({ error: "Mirror reflection request is too large" }, { status: 413 });
      }
      const parsed = MirrorReflectionRequestSchema.parse(JSON.parse(text));
      const batch = await generate(parsed);
      return Response.json(batch, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof ZodError) {
        return Response.json({ error: "Mirror reflection request does not match the seven-room contract" }, { status: 400 });
      }
      console.error(JSON.stringify({
        event: "mirror_reflection_failed",
        errorType: error instanceof Error ? error.name : typeof error,
      }));
      return Response.json(
        { error: "Mirror reflection engine did not produce a validated batch" },
        { status: 503, headers: { "cache-control": "no-store" } },
      );
    }
  };
}

export const POST = createMirrorReflectionPost();
