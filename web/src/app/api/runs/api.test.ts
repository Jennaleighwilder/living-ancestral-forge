import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GET as getBundle } from "./[runId]/bundle/route";
import { GET as getEvidence } from "./[runId]/evidence/route";
import { GET as getEvents } from "./[runId]/events/route";
import { POST as startRun } from "./route";
import { FilesystemRunStore } from "../../../server/run-transport/filesystem-store";
import { LocalPythonRunTransport } from "../../../server/run-transport/local-python";
import { configureRunTransport } from "../../../server/run-transport/singleton";

const REPO_ROOT = join(process.cwd(), "..");

async function waitForSeal(transport: LocalPythonRunTransport, runId: string) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if ((await transport.status(runId)).state === "SEALED") return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("API integration run did not seal");
}

describe("run API routes", () => {
  let root: string;
  let transport: LocalPythonRunTransport;
  let runId: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "forge-api-test-"));
    transport = new LocalPythonRunTransport({
      repoRoot: REPO_ROOT,
      store: new FilesystemRunStore(join(root, "runs")),
    });
    configureRunTransport(transport);
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("rejects invalid feed JSON and accepts a bounded legal request", async () => {
    const invalid = await startRun(new Request("http://local/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forge-session": "api-invalid" },
      body: JSON.stringify({ seed: "33", narrative_focus: "lineage" }),
    }));
    expect(invalid.status).toBe(400);

    const accepted = await startRun(new Request("http://local/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forge-session": "api-session" },
      body: JSON.stringify({ seed: 33, narrative_focus: "lineage" }),
    }));
    expect(accepted.status).toBe(202);
    const body = await accepted.json();
    expect(body.status).toBe("COMPUTING");
    runId = body.run_id;
  });

  it("returns structured reconnect events and a completed bundle", async () => {
    await waitForSeal(transport, runId);
    const firstResponse = await getEvents(
      new Request(`http://local/api/runs/${runId}/events`),
      { params: Promise.resolve({ runId }) },
    );
    expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json();
    expect(first.status).toBe("SEALED");
    expect(first.events.length).toBeGreaterThan(2);

    const cursor = first.events[1];
    const resumedResponse = await getEvents(
      new Request(
        `http://local/api/runs/${runId}/events?seq=${cursor.seq}&head=${cursor.event_hash}`,
      ),
      { params: Promise.resolve({ runId }) },
    );
    const resumed = await resumedResponse.json();
    expect(resumed.events).toEqual(first.events.slice(2));

    const wrongHead = await getEvents(
      new Request(`http://local/api/runs/${runId}/events?seq=1&head=${"f".repeat(64)}`),
      { params: Promise.resolve({ runId }) },
    );
    expect(wrongHead.status).toBe(409);

    const bundleResponse = await getBundle(
      new Request(`http://local/api/runs/${runId}/bundle`),
      { params: Promise.resolve({ runId }) },
    );
    expect(bundleResponse.status).toBe(200);
    expect((await bundleResponse.json()).run_id).toBe(runId);

    const evidenceResponse = await getEvidence(
      new Request(`http://local/api/runs/${runId}/evidence`),
      { params: Promise.resolve({ runId }) },
    );
    expect(evidenceResponse.status).toBe(200);
    const evidence = await evidenceResponse.json();
    expect(evidence.corpus.replayState.run_id).toBe(runId);
    expect(evidence.corpus.receipts).toHaveLength(20);
    expect(evidence.corpus.traceBatch.length).toBeGreaterThan(0);
    expect(evidence.verification.valid).toBe(true);

    const downloadResponse = await getBundle(
      new Request(`http://local/api/runs/${runId}/bundle?download=1`),
      { params: Promise.resolve({ runId }) },
    );
    expect(downloadResponse.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(downloadResponse.headers.get("content-type")).toBe("application/zip");
    expect(Buffer.from(await downloadResponse.arrayBuffer()).subarray(0, 2).toString("ascii")).toBe("PK");
  }, 20_000);

  it("returns the worker diagnostic when a run fails", async () => {
    const failedTransport = new LocalPythonRunTransport({
      repoRoot: join(root, "missing-repository"),
      store: new FilesystemRunStore(join(root, "failed-runs")),
    });
    configureRunTransport(failedTransport);
    const started = await failedTransport.start(
      { seed: 34, narrative_focus: "lineage" },
      "api-failed-worker",
    );
    const deadline = Date.now() + 3_000;
    while ((await failedTransport.status(started.runId)).state !== "FAILED") {
      if (Date.now() >= deadline) throw new Error("failed worker did not report its terminal state");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const response = await getEvents(
      new Request(`http://local/api/runs/${started.runId}/events`),
      { params: Promise.resolve({ runId: started.runId }) },
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe("FAILED");
    expect(body.error).toMatch(/ENOENT|no such file or directory/i);
  });
});
