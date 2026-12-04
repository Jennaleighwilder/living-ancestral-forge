export const RUN_TIMEOUT_MS = 60_000;
export const PROCESS_OUTPUT_LIMIT_BYTES = 64 * 1024;
export const VISITOR_RETENTION_MS = 24 * 60 * 60 * 1_000;
export const MAX_SESSION_ID_LENGTH = 128;
export const MAX_GLOBAL_RUNS = 8;

export function validateSessionId(value: string): string {
  if (!value || value.length > MAX_SESSION_ID_LENGTH || !/^[A-Za-z0-9._:-]+$/.test(value)) {
    throw new TypeError("session ID must be 1..128 portable characters");
  }
  return value;
}
