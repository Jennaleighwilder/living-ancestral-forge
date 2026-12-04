import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";

import {
  FeedRequestV1Schema,
  RunBundleV1Schema,
  ReplayStateV1Schema,
  type DomainEventV1,
  type FeedRequestV1,
  type RunBundleV1,
} from "../../lib/schemas/forge";
import type {
  BundleVerificationRecord,
  EvidenceCorpus,
  SealedEvidenceEnvelope,
  TracePulse,
} from "../../lib/evidence/types";
import { canonicalJson, verifyNextEvent } from "../../lib/run-store/verify-event";
import { FilesystemRunStore, type StoredRun } from "./filesystem-store";
import {
  MAX_GLOBAL_RUNS,
  PROCESS_OUTPUT_LIMIT_BYTES,
  RUN_TIMEOUT_MS,
  validateSessionId,
} from "./limits";
import type {
  RunCursor,
  RunEventPage,
  RunStart,
  RunStatus,
  RunTransport,
} from "./types";

export interface ProcessSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly maxOutputBytes: number;
}

export interface ProcessResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export function runBoundedProcess(spec: ProcessSpec): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(spec.command, [...spec.args], {
      cwd: spec.cwd,
      env: { ...spec.env } as NodeJS.ProcessEnv,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let byteCount = 0;
    let failure: Error | null = null;
    const fail = (error: Error) => {
      if (failure) return;
      failure = error;
      child.kill("SIGKILL");
    };
    const capture = (target: Buffer[]) => (chunk: Buffer) => {
      byteCount += chunk.byteLength;
      if (byteCount > spec.maxOutputBytes) {
        fail(new Error("child process exceeded its output limit"));
        return;
      }
      target.push(Buffer.from(chunk));
    };
    child.stdout.on("data", capture(stdout));
    child.stderr.on("data", capture(stderr));
    child.on("error", (error) => fail(error));
    const timer = setTimeout(() => {
      fail(new Error(`child process timed out after ${spec.timeoutMs}ms`));
    }, spec.timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failure) {
        reject(failure);
        return;
      }
      resolve({
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        exitCode: code ?? -1,
      });
    });
  });
}

export function buildPythonInvocation(input: Readonly<{
  repoRoot: string;
  outputDirectory: string;
  progressFile: string;
  archiveFile: string;
  seed: number;
  narrativeFocus: FeedRequestV1["narrative_focus"];
}>) {
  return {
    command: "python3",
    args: [
      "-m",
      "ancestral_forge.cli",
      "instrumented-run",
      "--output",
      input.outputDirectory,
      "--seed",
      String(input.seed),
      "--narrative-focus",
      input.narrativeFocus,
      "--progress-file",
      input.progressFile,
      "--archive",
      input.archiveFile,
    ],
    cwd: input.repoRoot,
  } as const;
}

function requestRunId(request: FeedRequestV1): string {
  const digest = createHash("sha256").update(canonicalJson(request), "utf8").digest("hex");
  return `sha256:${digest}`;
}

export async function verifyProgressSnapshot(
  raw: string,
  runId: string,
  cueMapVersion: number,
): Promise<{
  readonly events: readonly DomainEventV1[];
  readonly rejectedRaw: unknown | null;
  readonly reason: string | null;
}> {
  const complete = raw.endsWith("\n") ? raw : raw.slice(0, raw.lastIndexOf("\n") + 1);
  const events: DomainEventV1[] = [];
  let head = "0".repeat(64);
  for (const line of complete.split("\n").filter(Boolean)) {
    let candidate: unknown;
    try {
      candidate = JSON.parse(line);
    } catch {
      return { events, rejectedRaw: line, reason: "progress event is not JSON" };
    }
    const verified = await verifyNextEvent({
      event: candidate,
      expectedRunId: runId,
      expectedSeq: events.length,
      expectedPrevHash: head,
      seenEventIds: new Set(events.map((event) => event.event_id)),
      cueMapVersion,
    });
    if (!verified.ok) return { events, rejectedRaw: candidate, reason: verified.reason };
    events.push(verified.event);
    head = verified.event.event_hash;
  }
  return { events, rejectedRaw: null, reason: null };
}

async function boundedTrace(path: string): Promise<readonly TracePulse[]> {
  const first = new Map<string, TracePulse>();
  const last = new Map<string, TracePulse>();
  const lines = createInterface({ input: createReadStream(path).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of lines) {
    const pulse = JSON.parse(line) as TracePulse;
    if (!pulse.event_id) continue;
    if (!first.has(pulse.event_id)) first.set(pulse.event_id, pulse);
    last.set(pulse.event_id, pulse);
  }
  const result: TracePulse[] = [];
  for (const [eventId, opening] of first) {
    result.push(opening);
    const closing = last.get(eventId)!;
    if (closing.seq !== opening.seq) result.push(closing);
  }
  return result.sort((left, right) => left.seq - right.seq);
}

export interface LocalPythonRunTransportOptions {
  readonly repoRoot: string;
  readonly store: FilesystemRunStore;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

export class LocalPythonRunTransport implements RunTransport {
  readonly #repoRoot: string;
  readonly #store: FilesystemRunStore;
  readonly #timeoutMs: number;
  readonly #maxOutputBytes: number;
  readonly #sessionRuns = new Map<string, string>();
  #allocationTail: Promise<void> = Promise.resolve();

  constructor(options: LocalPythonRunTransportOptions) {
    this.#repoRoot = options.repoRoot;
    this.#store = options.store;
    this.#timeoutMs = options.timeoutMs ?? RUN_TIMEOUT_MS;
    this.#maxOutputBytes = options.maxOutputBytes ?? PROCESS_OUTPUT_LIMIT_BYTES;
  }

  async start(rawRequest: FeedRequestV1, rawSessionId: string): Promise<RunStart> {
    const request = FeedRequestV1Schema.parse(rawRequest);
    const sessionId = validateSessionId(rawSessionId);
    const prior = this.#allocationTail;
    let release!: () => void;
    this.#allocationTail = new Promise<void>((resolve) => { release = resolve; });
    await prior;
    try {
      await this.deleteExpired(Date.now());
      const activeId = this.#sessionRuns.get(sessionId);
      if (activeId) {
        const active = await this.#store.get(activeId);
        if (active?.state === "QUEUED" || active?.state === "COMPUTING") {
          throw new Error("browser session already has an active run");
        }
      }
      if (this.#store.activeCount() >= MAX_GLOBAL_RUNS) {
        throw new Error("the execution queue is full");
      }
      const runId = requestRunId(request);
      const record = await this.#store.allocate(runId, sessionId, Date.now());
      this.#sessionRuns.set(sessionId, runId);
      record.state = "COMPUTING";
      void this.#execute(record, request);
      return { runId, requestDigest: runId.slice(7), status: record.state };
    } finally {
      release();
    }
  }

  async #refreshProgress(record: StoredRun, path = record.progressFile): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    const snapshot = await verifyProgressSnapshot(raw, record.runId, 1);
    for (let index = 0; index < record.events.length; index += 1) {
      if (canonicalJson(record.events[index]) !== canonicalJson(snapshot.events[index])) {
        record.rejectedRaw = snapshot.events[index] ?? null;
        record.rejectionReason = `published event prefix changed at sequence ${index}`;
        return;
      }
    }
    if (snapshot.events.length < record.events.length) {
      record.rejectionReason = "published event prefix was truncated";
      return;
    }
    record.events = snapshot.events;
    if (snapshot.rejectedRaw !== null) {
      record.rejectedRaw = snapshot.rejectedRaw;
      record.rejectionReason = snapshot.reason;
    }
  }

  async #execute(record: StoredRun, request: FeedRequestV1): Promise<void> {
    try {
      const invocation = buildPythonInvocation({
        repoRoot: this.#repoRoot,
        outputDirectory: record.outputDirectory,
        progressFile: record.progressFile,
        archiveFile: record.archiveFile,
        seed: request.seed,
        narrativeFocus: request.narrative_focus,
      });
      const pathValue = process.env.PATH ?? "";
      const outcome: { result?: ProcessResult; error?: unknown } = {};
      void runBoundedProcess({
        ...invocation,
        env: {
          PATH: pathValue,
          PYTHONPATH: join(this.#repoRoot, "src"),
          PYTHONIOENCODING: "utf-8",
          ...(process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
        },
        timeoutMs: this.#timeoutMs,
        maxOutputBytes: this.#maxOutputBytes,
      }).then((result) => { outcome.result = result; }, (error: unknown) => { outcome.error = error; });
      while (!outcome.result && !outcome.error) {
        await this.#refreshProgress(record);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await this.#refreshProgress(record);
      if (outcome.error) throw outcome.error;
      const result = outcome.result!;
      if (result.exitCode !== 0) {
        throw new Error(`Forge worker exited ${result.exitCode}: ${result.stderr.trim() || "no diagnostic"}`);
      }
      const resultLines = result.stdout.trim().split("\n");
      if (resultLines.length !== 1) {
        throw new Error("Forge worker returned a non-structured result");
      }
      const workerResult = JSON.parse(resultLines[0]) as BundleVerificationRecord;
      if (workerResult.valid !== true || !Array.isArray(workerResult.errors) || workerResult.errors.length) {
        throw new Error("Forge worker did not verify its completed bundle");
      }
      if (record.rejectedRaw !== null || record.rejectionReason) {
        throw new Error(record.rejectionReason ?? "worker published an invalid event");
      }
      const eventsPath = join(record.outputDirectory, "observation", "events.jsonl");
      const finalSnapshot = await verifyProgressSnapshot(
        await readFile(eventsPath, "utf8"), record.runId, 1,
      );
      if (finalSnapshot.rejectedRaw !== null || finalSnapshot.reason) {
        record.rejectedRaw = finalSnapshot.rejectedRaw;
        throw new Error(finalSnapshot.reason ?? "sealed event file is invalid");
      }
      const events = finalSnapshot.events;
      const bundle = RunBundleV1Schema.parse(
        JSON.parse(await readFile(join(record.outputDirectory, "run-bundle.json"), "utf8")),
      );
      if (bundle.run_id !== record.runId || bundle.event_chain_head !== events.at(-1)?.event_hash) {
        throw new Error("Forge output identity does not match the requested run");
      }
      record.events = events;
      record.bundle = bundle;
      record.verification = workerResult;
      await readFile(record.archiveFile);
      record.state = "SEALED";
    } catch (error) {
      record.error = error instanceof Error ? error.message : "unknown worker failure";
      record.rejectionReason ??= record.error;
      record.state = "FAILED";
    }
  }

  async events(runId: string, cursor: RunCursor | null): Promise<RunEventPage> {
    const record = await this.#required(runId);
    const events = record.events;
    let start = 0;
    if (cursor) {
      if (!Number.isInteger(cursor.seq) || cursor.seq < 0 || cursor.seq >= events.length) {
        throw new Error("reconnect cursor sequence is outside the verified run");
      }
      if (events[cursor.seq].event_hash !== cursor.headHash) {
        throw new Error("reconnect cursor head does not match the stored chain");
      }
      start = cursor.seq + 1;
    }
    const suffix = events.slice(start);
    const last = events.at(-1);
    return {
      events: suffix,
      status: record.state,
      error: record.error,
      cursor: last ? { seq: last.seq, headHash: last.event_hash } : null,
      rejectedRaw: record.rejectedRaw,
    };
  }

  async bundle(runId: string): Promise<RunBundleV1> {
    const record = await this.#required(runId);
    if (record.state !== "SEALED" || !record.bundle) {
      throw new Error("run bundle is not sealed");
    }
    return record.bundle;
  }

  async evidence(runId: string): Promise<SealedEvidenceEnvelope> {
    const record = await this.#required(runId);
    if (record.state !== "SEALED" || !record.bundle) {
      throw new Error("run evidence is not sealed");
    }
    if (!record.verification) throw new Error("run verifier result is unavailable");
    const paths = {
      canonical: join(record.outputDirectory, "canonical-payload.json"),
      cueMap: join(record.outputDirectory, "cue-map.json"),
      claims: join(record.outputDirectory, "claims.json"),
      replay: join(record.outputDirectory, "replay-state.json"),
      events: join(record.outputDirectory, "observation", "events.jsonl"),
      receipts: join(record.outputDirectory, "v1", "receipts.jsonl"),
      inventory: join(record.outputDirectory, "observation", "source-inventory.json"),
      trace: join(record.outputDirectory, "observation", "trace.jsonl.gz"),
    };
    const [canonicalPayloadText, cueMapText, claimsArtifactText, replayStateText,
      eventsText, receiptsText, sourceInventoryText, traceBatch] = await Promise.all([
      readFile(/*turbopackIgnore: true*/ paths.canonical, "utf8"),
      readFile(/*turbopackIgnore: true*/ paths.cueMap, "utf8"),
      readFile(/*turbopackIgnore: true*/ paths.claims, "utf8"),
      readFile(/*turbopackIgnore: true*/ paths.replay, "utf8"),
      readFile(/*turbopackIgnore: true*/ paths.events, "utf8"),
      readFile(/*turbopackIgnore: true*/ paths.receipts, "utf8"),
      readFile(/*turbopackIgnore: true*/ paths.inventory, "utf8"),
      boundedTrace(paths.trace),
    ]);
    const canonical = JSON.parse(canonicalPayloadText) as {
      readonly schema: string;
      readonly payload?: Record<string, unknown>;
      readonly payload_sha256: string;
    };
    const payload = canonical.payload;
    if (!payload || payload.run_id !== runId) {
      throw new Error("canonical evidence identity does not match the requested run");
    }
    const replayState = ReplayStateV1Schema.parse(payload.replay_state);
    const cueMap = JSON.parse(cueMapText) as unknown;
    const claimsArtifact = JSON.parse(claimsArtifactText) as EvidenceCorpus["claims"];
    const sourceInventoryArtifact = JSON.parse(sourceInventoryText) as Record<string, unknown>;
    const inventoryFiles = Array.isArray(sourceInventoryArtifact.files)
      ? sourceInventoryArtifact.files as Array<Record<string, unknown>>
      : [];
    const sourceFiles: Record<string, string> = {};
    for (const entry of inventoryFiles) {
      const path = entry.path;
      if (typeof path !== "string" || !/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(path)) {
        throw new Error("source inventory contains an unsafe path");
      }
      sourceFiles[path] = await readFile(
        /*turbopackIgnore: true*/ join(record.outputDirectory, "source", path),
        "utf8",
      );
    }
    const corpus = {
      receipts: payload.receipts,
      report: payload.report,
      claims: claimsArtifact,
      replayState,
      sourceInventory: sourceInventoryArtifact,
      sourceFiles,
      heldoutCommitments: payload.commitments,
      heldoutDisclosure: payload.disclosure,
      traceBatch,
    } as EvidenceCorpus;
    return {
      corpus,
      verification: record.verification,
      canonicalPayload: canonical as SealedEvidenceEnvelope["canonicalPayload"],
      canonicalPayloadText,
      cueMap,
      cueMapText,
      claimsArtifact,
      claimsArtifactText,
      replayStateText,
      eventsText,
      receiptsText,
      sourceInventoryArtifact,
      sourceInventoryText,
    };
  }

  async archive(runId: string) {
    const record = await this.#required(runId);
    if (record.state !== "SEALED" || !record.bundle || !record.verification) {
      throw new Error("run archive is not sealed");
    }
    const bytes = await readFile(record.archiveFile);
    return {
      bytes,
      filename: `forge-${runId.slice(7, 19)}-bundle.zip`,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  }

  async status(runId: string): Promise<RunStatus> {
    const record = await this.#required(runId);
    return { runId, state: record.state, error: record.error };
  }

  async deleteExpired(now: number): Promise<readonly string[]> {
    const removed = await this.#store.deleteExpired(now);
    for (const [sessionId, runId] of this.#sessionRuns) {
      if (removed.includes(runId)) this.#sessionRuns.delete(sessionId);
    }
    return removed;
  }

  async #required(runId: string): Promise<StoredRun> {
    const record = await this.#store.get(runId);
    if (!record) throw new Error("run not found");
    return record;
  }
}
