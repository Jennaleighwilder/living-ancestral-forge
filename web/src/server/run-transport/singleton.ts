import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { FilesystemRunStore } from "./filesystem-store";
import { LocalPythonRunTransport } from "./local-python";
import type { RunTransport } from "./types";

let configured: RunTransport | null = null;

export function configureRunTransport(transport: RunTransport): void {
  configured = transport;
}

export function getRunTransport(): RunTransport {
  if (!configured) {
    const repoRoot = resolve(process.cwd(), "..");
    configured = new LocalPythonRunTransport({
      repoRoot,
      store: new FilesystemRunStore(resolve(tmpdir(), `living-ancestral-forge-${process.pid}`)),
    });
  }
  return configured;
}
