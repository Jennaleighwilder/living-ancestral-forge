import { pathToFileURL } from "node:url";

const DIGEST = /^sha256:[0-9a-f]{64}$/u;

export function parseColdRecoveryArgs(argv) {
  let objectSha256 = null;
  let expectedChainHead = null;
  let dryRun = true;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--object") objectSha256 = argv[++index] ?? null;
    else if (flag === "--chain-head") expectedChainHead = argv[++index] ?? null;
    else if (flag === "--execute") dryRun = false;
    else throw new TypeError(`unknown cold-recovery flag: ${flag}`);
  }
  if (!objectSha256 || !expectedChainHead) {
    throw new TypeError("cold recovery requires both --object and --chain-head");
  }
  if (!DIGEST.test(objectSha256)) throw new TypeError("--object must be one canonical SHA-256 digest");
  if (!DIGEST.test(expectedChainHead)) {
    throw new TypeError("--chain-head must be one canonical SHA-256 digest");
  }
  return { objectSha256, expectedChainHead, dryRun };
}

export async function runColdRecoveryCli(argv = process.argv.slice(2)) {
  const options = parseColdRecoveryArgs(argv);
  const { runColdRecoveryCli } = await import("../web/src/server/helix/operator-cli.ts");
  return runColdRecoveryCli(options);
}

async function main() {
  try {
    process.stdout.write(`${JSON.stringify(await runColdRecoveryCli(), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({
      error: error instanceof Error ? error.name : "Error",
      code: error && typeof error === "object" && "code" in error ? error.code : "OPERATOR_FAILED",
    })}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
