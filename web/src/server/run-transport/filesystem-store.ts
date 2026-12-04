import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

import type { BundleVerificationRecord } from "../../lib/evidence/types";
import type { DomainEventV1, RunBundleV1 } from "../../lib/schemas/forge";
import { VISITOR_RETENTION_MS } from "./limits";
import type { WorkerState } from "./types";

export interface StoredRun {
  readonly runId: string;
  readonly sessionId: string;
  readonly workspace: string;
  readonly outputDirectory: string;
  readonly progressFile: string;
  readonly archiveFile: string;
  readonly createdAt: number;
  readonly expiresAt: number;
  state: WorkerState;
  error: string | null;
  events: readonly DomainEventV1[];
  bundle: RunBundleV1 | null;
  verification: BundleVerificationRecord | null;
  rejectedRaw: unknown | null;
  rejectionReason: string | null;
}

export class FilesystemRunStore {
  readonly root: string;
  readonly #records = new Map<string, StoredRun>();
  readonly #reservations = new Set<string>();

  constructor(root: string) {
    this.root = resolve(root);
  }

  async allocate(runId: string, sessionId: string, now: number): Promise<StoredRun> {
    if (this.#records.has(runId) || this.#reservations.has(runId)) {
      throw new Error("run ID is already allocated");
    }
    this.#reservations.add(runId);
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      const workspace = await mkdtemp(join(this.root, "run-"));
      const record: StoredRun = {
        runId,
        sessionId,
        workspace,
        outputDirectory: join(workspace, "output"),
        progressFile: join(workspace, "progress.jsonl"),
        archiveFile: join(workspace, "verified-bundle.zip"),
        createdAt: now,
        expiresAt: now + VISITOR_RETENTION_MS,
        state: "QUEUED",
        error: null,
        events: [],
        bundle: null,
        verification: null,
        rejectedRaw: null,
        rejectionReason: null,
      };
      this.#records.set(runId, record);
      return record;
    } finally {
      this.#reservations.delete(runId);
    }
  }

  async get(runId: string): Promise<StoredRun | null> {
    return this.#records.get(runId) ?? null;
  }

  async remove(runId: string): Promise<boolean> {
    const record = this.#records.get(runId);
    if (!record) return false;
    const workspace = resolve(record.workspace);
    if (!workspace.startsWith(`${this.root}${sep}`)) {
      throw new Error("refusing to remove a workspace outside the visitor-run root");
    }
    await rm(workspace, { recursive: true, force: true });
    this.#records.delete(runId);
    return true;
  }

  async deleteExpired(now: number): Promise<readonly string[]> {
    const removed: string[] = [];
    for (const record of this.#records.values()) {
      if (record.expiresAt < now && record.state !== "COMPUTING" && record.state !== "QUEUED") {
        await this.remove(record.runId);
        removed.push(record.runId);
      }
    }
    return removed.sort();
  }

  activeCount(): number {
    return this.#reservations.size + Array.from(this.#records.values()).filter(
      (record) => record.state === "QUEUED" || record.state === "COMPUTING",
    ).length;
  }
}
