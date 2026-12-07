import { createHash } from "node:crypto";
import { ZodError } from "zod";

import { HelixError } from "../helix/contracts";
import { MurderAuthorityError } from "./authority";
import { ForgeBindingError } from "./forge-binding";
import type { MurderApiRuntime } from "./api-runtime";

const MAX_BODY_BYTES = 32 * 1024;
const REQUESTS_PER_MINUTE = 30;

export class MurderHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "MurderHttpError";
  }
}

export function requireBrowserSession(request: Request): string {
  const value = request.headers.get("x-forge-session");
  if (!value || !/^[A-Za-z0-9._:-]{8,128}$/.test(value)) {
    throw new MurderHttpError(401, "authorized Forge browser session required");
  }
  return value;
}

export async function readBoundedJson(request: Request, maximumBytes: number = MAX_BODY_BYTES): Promise<unknown> {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1 || maximumBytes > 1_500_000) {
    throw new TypeError("invalid Murder request size bound");
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maximumBytes) {
    throw new MurderHttpError(413, `Murder request exceeds ${maximumBytes} bytes`);
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > maximumBytes) {
    throw new MurderHttpError(413, `Murder request exceeds ${maximumBytes} bytes`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new MurderHttpError(400, "request body must be JSON");
  }
}

export async function enforceMurderRateLimit(input: {
  readonly runtime: MurderApiRuntime;
  readonly request: Request;
  readonly browserSession: string;
  readonly now?: number;
}): Promise<void> {
  const ip = input.request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const keyDigest = createHash("sha256")
    .update(`${input.browserSession}\0${ip}\0${new URL(input.request.url).pathname}`)
    .digest("hex");
  const nowSeconds = Math.floor((input.now ?? Date.now()) / 1000);
  const windowStartEpochSeconds = nowSeconds - (nowSeconds % 60);
  const result = await input.runtime.rateLimiter.consumeRateLimit({
    keyDigest,
    windowStartEpochSeconds,
    limit: REQUESTS_PER_MINUTE,
  });
  if (result === "LIMITED") throw new MurderHttpError(429, "Murder request rate exceeded");
}

export function murderErrorResponse(error: unknown): Response {
  if (error instanceof MurderHttpError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return Response.json({ error: "Murder request failed validation" }, { status: 400 });
  }
  if (error instanceof ForgeBindingError) {
    return Response.json({ error: error.message }, { status: 409 });
  }
  if (error instanceof MurderAuthorityError) {
    return Response.json({ error: error.message, code: error.code }, { status: 409 });
  }
  console.error("Murder API request failed", {
    name: error instanceof Error ? error.name : "UnknownError",
    ...(error instanceof HelixError ? { code: error.code, reason: error.message } : {}),
  });
  return Response.json({ error: "Murder authority unavailable" }, { status: 503 });
}
