import {
  DomainEventV1FloatPaths,
  DomainEventV1Schema,
  type DomainEventV1,
} from "../schemas/forge";

const GENESIS_HASH = "0".repeat(64);
const CHAIN_FIELDS = new Set(["event_id", "prev_hash", "event_hash"]);

type JsonPrimitive = null | boolean | number | string;
type JsonValue = JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export type EventVerification =
  | { readonly ok: true; readonly event: DomainEventV1 }
  | { readonly ok: false; readonly reason: string };

export interface VerifyNextEventInput {
  readonly event: unknown;
  readonly expectedRunId: string;
  readonly expectedSeq: number;
  readonly expectedPrevHash: string;
  readonly seenEventIds: ReadonlySet<string>;
  readonly cueMapVersion: number;
}

function normalizedJson(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("canonical JSON does not permit nonfinite numbers");
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(normalizedJson);
  }
  if (typeof value !== "object") {
    throw new TypeError("canonical JSON accepts only JSON values");
  }
  const record = value as { readonly [key: string]: unknown };
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, normalizedJson(record[key])]),
  );
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalizedJson(value));
}

function canonicalJsonWithFloatPaths(
  value: JsonValue,
  decimalPaths: ReadonlySet<string>,
  path = "",
): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("canonical JSON does not permit nonfinite numbers");
    return decimalPaths.has(path) && Number.isInteger(value) ? `${value}.0` : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry, index) => canonicalJsonWithFloatPaths(
      entry,
      decimalPaths,
      `${path}[${index}]`,
    )).join(",")}]`;
  }
  const record = value as { readonly [key: string]: JsonValue };
  return `{${Object.keys(record).sort().map((key) => {
    const childPath = path ? `${path}.${key}` : key;
    return `${JSON.stringify(key)}:${canonicalJsonWithFloatPaths(record[key], decimalPaths, childPath)}`;
  }).join(",")}}`;
}

function valueAtPath(value: JsonValue, path: string): JsonValue | undefined {
  let current: JsonValue | undefined = value;
  for (const part of path.split(".")) {
    if (!current || Array.isArray(current) || typeof current !== "object") return undefined;
    current = (current as { readonly [key: string]: JsonValue })[part];
  }
  return current;
}

function floatRepresentations(body: Record<string, JsonValue>, eventType: DomainEventV1["event_type"]) {
  const paths = DomainEventV1FloatPaths[eventType];
  const ambiguous = paths.filter((path) => Number.isInteger(valueAtPath(body, path)));
  const variants: ReadonlySet<string>[] = [];
  for (let mask = 0; mask < 2 ** ambiguous.length; mask += 1) {
    variants.push(new Set(ambiguous.filter((_path, index) => Boolean(mask & (1 << index)))));
  }
  return variants;
}

export async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const encoded = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const buffer = encoded.buffer.slice(
    encoded.byteOffset,
    encoded.byteOffset + encoded.byteLength,
  ) as ArrayBuffer;
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function canonicalEventJson(event: DomainEventV1): Promise<string> {
  const body = eventBody(event);
  for (const representation of floatRepresentations(body, event.event_type)) {
    const candidate = `sha256:${await sha256Hex(canonicalJsonWithFloatPaths(body, representation))}`;
    if (event.event_id === candidate) {
      return canonicalJsonWithFloatPaths({
        ...body,
        event_id: event.event_id,
        prev_hash: event.prev_hash,
        event_hash: event.event_hash,
      }, representation);
    }
  }
  throw new TypeError("event has no authentic canonical representation");
}

function eventBody(event: DomainEventV1): Record<string, JsonValue> {
  return Object.fromEntries(
    Object.entries(event).filter(([key]) => !CHAIN_FIELDS.has(key)),
  ) as Record<string, JsonValue>;
}

export async function verifyNextEvent(input: VerifyNextEventInput): Promise<EventVerification> {
  if (input.cueMapVersion !== 1) {
    return { ok: false, reason: `unsupported cue-map version ${input.cueMapVersion}` };
  }
  const parsed = DomainEventV1Schema.safeParse(input.event);
  if (!parsed.success) {
    return { ok: false, reason: "event failed the Phase A schema" };
  }
  const event = parsed.data;
  if (event.run_id !== input.expectedRunId) {
    return { ok: false, reason: "event run ID does not match the requested run" };
  }
  if (event.seq !== input.expectedSeq) {
    return { ok: false, reason: `event sequence ${event.seq} does not follow ${input.expectedSeq - 1}` };
  }
  if (event.prev_hash !== input.expectedPrevHash) {
    return { ok: false, reason: "event previous hash does not match the verified head" };
  }
  if (input.seenEventIds.has(event.event_id)) {
    return { ok: false, reason: "event ID is duplicated in the verified prefix" };
  }
  if (event.seq === 0) {
    if (event.event_type !== "run.opened" || event.caused_by !== null || event.prev_hash !== GENESIS_HASH) {
      return { ok: false, reason: "the event chain does not begin at the Phase A genesis" };
    }
  } else if (event.event_type === "run.opened" || event.caused_by === null
    || !input.seenEventIds.has(event.caused_by)) {
    return { ok: false, reason: "event causal parent is not in the verified prefix" };
  }

  const body = eventBody(event);
  let matchingRepresentation: ReadonlySet<string> | null = null;
  for (const representation of floatRepresentations(body, event.event_type)) {
    const candidate = `sha256:${await sha256Hex(canonicalJsonWithFloatPaths(body, representation))}`;
    if (event.event_id === candidate) {
      matchingRepresentation = representation;
      break;
    }
  }
  if (!matchingRepresentation) {
    return { ok: false, reason: "event ID hash does not match its canonical body" };
  }
  const eventHash = await sha256Hex(canonicalJsonWithFloatPaths({
    ...body,
    event_id: event.event_id,
    prev_hash: event.prev_hash,
  }, matchingRepresentation));
  if (event.event_hash !== eventHash) {
    return { ok: false, reason: "event chain hash does not match its canonical link" };
  }
  return { ok: true, event };
}
