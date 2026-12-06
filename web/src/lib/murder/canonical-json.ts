type JsonPrimitive = null | boolean | number | string;
type JsonValue = JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };

function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => (
    `${JSON.stringify(key)}:${canonicalJson((value as Record<string, JsonValue>)[key])}`
  )).join(",")}}`;
}

function toCanonicalValue(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(toCanonicalValue);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(
      ([key, entry]) => [key, toCanonicalValue(entry)],
    ));
  }
  throw new TypeError("Murder receipts may contain only canonical JSON values");
}

export function canonicalReceiptBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalJson(toCanonicalValue(value)));
}
