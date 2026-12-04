import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pythonProducedEvents } from "../../lib/schemas/fixtures";
import { FilesystemRunStore } from "./filesystem-store";
import {
  LocalPythonRunTransport,
  buildPythonInvocation,
  runBoundedProcess,
  verifyProgressSnapshot,
} from "./local-python";

const REPO_ROOT = join(process.cwd(), "..");

async function waitUntilComplete(transport: LocalPythonRunTransport, runId: string) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const status = await transport.status(runId);
    if (status.state === "SEALED" || status.state === "FAILED") return status;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("run did not finish before the integration deadline");
}

describe("bounded child process", () => {
  it("passes hostile-looking text as one literal argument without a shell", async () => {
    const markerRoot = await mkdtemp(join(tmpdir(), "forge-no-shell-"));
    const marker = join(markerRoot, "must-not-exist");
    const hostile = `; touch ${marker}`;
    const result = await runBoundedProcess({
      command: process.execPath,
      args: ["-e", "process.stdout.write(process.argv[1])", hostile],
      cwd: process.cwd(),
      env: { PATH: process.env.PATH ?? "" },
      timeoutMs: 1_000,
      maxOutputBytes: 1_024,
    });
    expect(result.stdout).toBe(hostile);
    await expect(stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
    await rm(markerRoot, { recursive: true, force: true });
  });

  it("terminates a process at its configured deadline", async () => {
    await expect(runBoundedProcess({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 10000)"],
      cwd: process.cwd(),
      env: { PATH: process.env.PATH ?? "" },
      timeoutMs: 25,
      maxOutputBytes: 1_024,
    })).rejects.toThrow("timed out");
  });

  it("fails closed when stdout or stderr exceeds the byte budget", async () => {
    await expect(runBoundedProcess({
      command: process.execPath,
      args: ["-e", "process.stdout.write('x'.repeat(2048))"],
      cwd: process.cwd(),
      env: { PATH: process.env.PATH ?? "" },
      timeoutMs: 1_000,
      maxOutputBytes: 128,
    })).rejects.toThrow("output limit");
  });
});

describe("local Python run transport", () => {
  let root: string;
  let canonicalFixture: string;
  let store: FilesystemRunStore;
  let transport: LocalPythonRunTransport;
  let runId: string;

  beforeAll(async () => {
    const parent = await mkdtemp(join(tmpdir(), "forge-transport-test-"));
    root = join(parent, "visitor-runs");
    canonicalFixture = join(parent, "canonical", "seed-33.json");
    await mkdir(dirname(canonicalFixture), { recursive: true });
    await writeFile(canonicalFixture, "canonical fixture\n", "utf8");
    store = new FilesystemRunStore(root);
    transport = new LocalPythonRunTransport({ repoRoot: REPO_ROOT, store });
    const started = await transport.start({ seed: 33, narrative_focus: "lineage" }, "session-a");
    runId = started.runId;
  }, 20_000);

  afterAll(async () => {
    await rm(dirname(root), { recursive: true, force: true });
  });

  it("builds the fixed Python module invocation with an argument array", () => {
    expect(buildPythonInvocation({
      repoRoot: REPO_ROOT,
      outputDirectory: "/isolated/output",
      progressFile: "/isolated/progress.jsonl",
      archiveFile: "/isolated/bundle.zip",
      seed: 33,
      narrativeFocus: "fixed",
    })).toEqual({
      command: "python3",
      args: [
        "-m",
        "ancestral_forge.cli",
        "instrumented-run",
        "--output",
        "/isolated/output",
        "--seed",
        "33",
        "--narrative-focus",
        "fixed",
        "--progress-file",
        "/isolated/progress.jsonl",
        "--archive",
        "/isolated/bundle.zip",
      ],
      cwd: REPO_ROOT,
    });
  });

  it("allocates an empty isolated workspace with a nonexistent output target", async () => {
    const isolated = await store.allocate(`sha256:${"0".repeat(64)}`, "isolated-session", Date.now());
    expect(await readdir(isolated.workspace)).toEqual([]);
    await expect(stat(isolated.outputDirectory)).rejects.toMatchObject({ code: "ENOENT" });
    await store.remove(isolated.runId);
  });

  it("validates seed and focus before process launch", async () => {
    await expect(transport.start({ seed: -1, narrative_focus: "lineage" }, "bad-seed")).rejects.toThrow();
    await expect(transport.start(
      { seed: 1, narrative_focus: "wrong" } as never,
      "bad-focus",
    )).rejects.toThrow();
  });

  it("permits only one computing run per browser session", async () => {
    await expect(
      transport.start({ seed: 34, narrative_focus: "fixed" }, "session-a"),
    ).rejects.toThrow("active run");
  });

  it("publishes a verified prefix while the real worker is still computing", async () => {
    const deadline = Date.now() + 15_000;
    let observed = false;
    while (Date.now() < deadline) {
      const page = await transport.events(runId, null);
      if (page.status === "COMPUTING" && page.events.length > 0) {
        observed = true;
        expect(page.events.at(-1)?.seq).toBe(page.events.length - 1);
        break;
      }
      if (page.status === "SEALED" || page.status === "FAILED") break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(observed).toBe(true);
  }, 20_000);

  it("preserves a valid prefix and raw unknown event for accessible rejection", async () => {
    const unknown = {
      ...pythonProducedEvents[1],
      seq: 1,
      event_type: "future.unknown_event",
    };
    const snapshot = await verifyProgressSnapshot(
      `${JSON.stringify(pythonProducedEvents[0])}\n${JSON.stringify(unknown)}\n`,
      pythonProducedEvents[0].run_id,
      1,
    );
    expect(snapshot.events).toEqual([pythonProducedEvents[0]]);
    expect(snapshot.rejectedRaw).toEqual(unknown);
    expect(snapshot.reason).toContain("schema");
  });

  it("runs seed 33, replays exactly from a verified cursor, and exposes the sealed bundle", async () => {
    const status = await waitUntilComplete(transport, runId);
    expect(status.state).toBe("SEALED");

    const all = await transport.events(runId, null);
    expect(all.events).toHaveLength(pythonProducedEvents.length);
    const middle = all.events[Math.floor(all.events.length / 2)];
    const resumed = await transport.events(runId, {
      seq: middle.seq,
      headHash: middle.event_hash,
    });
    expect(resumed.events).toEqual(all.events.slice(middle.seq + 1));
    expect(resumed.events[0].prev_hash).toBe(middle.event_hash);

    await expect(transport.events(runId, {
      seq: middle.seq,
      headHash: "f".repeat(64),
    })).rejects.toThrow("cursor head");

    const bundle = await transport.bundle(runId);
    expect(bundle.run_id).toBe(runId);
    expect(bundle.event_chain_head).toBe(all.events.at(-1)?.event_hash);

    const evidence = await transport.evidence(runId);
    expect(evidence.corpus.receipts).toHaveLength(20);
    expect(evidence.corpus.traceBatch.length).toBeGreaterThan(0);
    expect(Object.keys(evidence.corpus.sourceFiles).length).toBeGreaterThan(0);
    expect(evidence.corpus.replayState).not.toBeNull();
    expect(evidence.corpus.replayState!.run_id).toBe(runId);
    expect(evidence.verification.valid).toBe(true);

    const archive = await transport.archive(runId);
    expect(archive.bytes.subarray(0, 2).toString("ascii")).toBe("PK");
    const extracted = join(root, "extracted-download");
    const archivePath = join(root, "download.zip");
    await writeFile(archivePath, archive.bytes);
    const unzip = await runBoundedProcess({
      command: "python3",
      args: ["-m", "zipfile", "-e", archivePath, extracted],
      cwd: REPO_ROOT,
      env: { PATH: process.env.PATH ?? "" },
      timeoutMs: 10_000,
      maxOutputBytes: 16_384,
    });
    expect(unzip.exitCode).toBe(0);
    const verifiedDownload = await runBoundedProcess({
      command: "python3",
      args: ["-m", "ancestral_forge.cli", "verify-bundle", "--bundle", extracted],
      cwd: REPO_ROOT,
      env: { PATH: process.env.PATH ?? "", PYTHONPATH: join(REPO_ROOT, "src") },
      timeoutMs: 10_000,
      maxOutputBytes: 16_384,
    });
    expect(verifiedDownload.exitCode, verifiedDownload.stderr).toBe(0);
  }, 20_000);

  it("executes the declared non-lineage focus under the matching run identity", async () => {
    const started = await transport.start({ seed: 34, narrative_focus: "fixed" }, "session-fixed");
    const status = await waitUntilComplete(transport, started.runId);
    expect(status.state).toBe("SEALED");
    const evidence = await transport.evidence(started.runId);
    expect(evidence.corpus.replayState).not.toBeNull();
    expect(evidence.corpus.replayState!.request).toEqual({ seed: 34, narrative_focus: "fixed" });
  }, 20_000);

  it("serializes concurrent allocation and sweeps expired completed workspaces", async () => {
    const concurrentRoot = join(dirname(root), "concurrent-runs");
    const concurrentStore = new FilesystemRunStore(concurrentRoot);
    const concurrent = new LocalPythonRunTransport({ repoRoot: REPO_ROOT, store: concurrentStore });
    const expired = await concurrentStore.allocate(`sha256:${"e".repeat(64)}`, "expired", 0);
    expired.state = "SEALED";
    const starts = await Promise.allSettled([
      concurrent.start({ seed: 81, narrative_focus: "fixed" }, "same-session"),
      concurrent.start({ seed: 82, narrative_focus: "random" }, "same-session"),
    ]);
    expect(starts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(starts.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(await concurrentStore.get(expired.runId)).toBeNull();
    const accepted = starts.find((result) => result.status === "fulfilled");
    if (accepted?.status === "fulfilled") await waitUntilComplete(concurrent, accepted.value.runId);
  }, 20_000);

  it("expires visitor workspaces without touching canonical fixtures", async () => {
    const record = await store.get(runId);
    expect(record).not.toBeNull();
    const removed = await transport.deleteExpired(record!.expiresAt + 1);
    expect(removed).toEqual([runId]);
    expect(await readFile(canonicalFixture, "utf8")).toBe("canonical fixture\n");
  });
});
