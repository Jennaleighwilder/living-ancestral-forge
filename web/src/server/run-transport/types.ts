import type {
  DomainEventV1,
  FeedRequestV1,
  RunBundleV1,
} from "../../lib/schemas/forge";
import type { SealedEvidenceEnvelope } from "../../lib/evidence/types";

export type WorkerState = "QUEUED" | "COMPUTING" | "SEALED" | "FAILED";

export interface RunStart {
  readonly runId: string;
  readonly requestDigest: string;
  readonly status: WorkerState;
}

export interface RunStatus {
  readonly runId: string;
  readonly state: WorkerState;
  readonly error: string | null;
}

export interface RunCursor {
  readonly seq: number;
  readonly headHash: string;
}

export interface RunEventPage {
  readonly events: readonly DomainEventV1[];
  readonly status: WorkerState;
  readonly error: string | null;
  readonly cursor: RunCursor | null;
  readonly rejectedRaw: unknown | null;
}

export interface RunArchive {
  readonly bytes: Buffer;
  readonly filename: string;
  readonly sha256: string;
}

export interface RunTransport {
  start(request: FeedRequestV1, sessionId: string): Promise<RunStart>;
  events(runId: string, cursor: RunCursor | null): Promise<RunEventPage>;
  bundle(runId: string): Promise<RunBundleV1>;
  evidence(runId: string): Promise<SealedEvidenceEnvelope>;
  archive(runId: string): Promise<RunArchive>;
  status(runId: string): Promise<RunStatus>;
  deleteExpired(now: number): Promise<readonly string[]>;
}
