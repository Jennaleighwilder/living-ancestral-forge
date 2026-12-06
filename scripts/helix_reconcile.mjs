import { pathToFileURL } from "node:url";

const DIGEST = /^sha256:[0-9a-f]{64}$/u;

function integerFlag(value, name, maximum) {
  if (!/^[1-9][0-9]*$/u.test(value ?? "")) throw new TypeError(`${name} must be a positive integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new TypeError(`${name} must not exceed ${maximum}`);
  }
  return parsed;
}

export function parseReconcileArgs(argv) {
  let pageSize = 25;
  let maxObjects = 100;
  let repair = false;
  let objectSha256 = null;
  let expectedChainHead = null;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--page-size") pageSize = integerFlag(argv[++index], "--page-size", 100);
    else if (flag === "--max-objects") maxObjects = integerFlag(argv[++index], "--max-objects", 1_000);
    else if (flag === "--repair") repair = true;
    else if (flag === "--object") objectSha256 = argv[++index] ?? null;
    else if (flag === "--chain-head") expectedChainHead = argv[++index] ?? null;
    else throw new TypeError(`unknown reconcile flag: ${flag}`);
  }
  if (repair && (!objectSha256 || !expectedChainHead)) {
    throw new TypeError("--repair requires both --object and --chain-head");
  }
  if (!repair && (objectSha256 || expectedChainHead)) {
    throw new TypeError("--object and --chain-head are accepted only with --repair");
  }
  if (objectSha256 && !DIGEST.test(objectSha256)) throw new TypeError("--object must be one canonical SHA-256 digest");
  if (expectedChainHead && !DIGEST.test(expectedChainHead)) {
    throw new TypeError("--chain-head must be one canonical SHA-256 digest");
  }
  return {
    pageSize,
    maxObjects,
    repair: repair ? { objectSha256, expectedChainHead } : null,
  };
}

export async function runReconcileCli(argv = process.argv.slice(2)) {
  const options = parseReconcileArgs(argv);
  const { runReconcileCli } = await import("../web/src/server/helix/operator-cli.ts");
  return runReconcileCli(options);
}

async function main() {
  try {
    process.stdout.write(`${JSON.stringify(await runReconcileCli(), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({
      error: error instanceof Error ? error.name : "Error",
      code: error && typeof error === "object" && "code" in error ? error.code : "OPERATOR_FAILED",
    })}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
