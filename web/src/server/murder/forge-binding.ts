import { createHash } from "node:crypto";

import type { MurderAttempt } from "../../lib/murder/contracts";
import { ROOM_TUMBLERS } from "../../lib/murder/contracts";
import { expectedRoomEventIds, murderRoomForEvent } from "../../lib/murder/room-events";
import { acceptEvent, createVerifiedRunState, sealRun } from "../../lib/run-store/reducer";
import { canonicalJson } from "../../lib/run-store/verify-event";
import {
  DomainEventV1Schema,
  RunBundleV1Schema,
  type DomainEventV1,
  type RunBundleV1,
} from "../../lib/schemas/forge";
import { pythonProducedBundle, pythonProducedEvents } from "../../lib/schemas/fixtures";
import type { RunTransport } from "../run-transport/types";

const REQUIRED_EVENT_GROUPS: Readonly<Record<number, readonly (readonly DomainEventV1["event_type"][])[]>> = {
  1: [["run.opened"], ["task.declared"]],
  2: [["parents.loaded"], ["child.bred"], ["children.ranked"]],
  3: [["rollback.snapshot_captured"], ["public.suite.passed", "public.suite.failed"]],
  4: [["hidden.access_consumed"], ["hidden.suite.passed", "hidden.suite.failed"]],
  5: [["rollback.restored"]],
  6: [["admission.prepared"], ["admission.committed", "admission.aborted"]],
  7: [["manifest.sealed"]],
};

export class ForgeBindingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForgeBindingError";
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function digestProof(proof: string, runId: string, body: unknown): string {
  return sha256(canonicalJson({
    schema: "murder.final-proof/v1",
    proof,
    run_id: runId,
    body,
  }));
}

function requireBundleFile(bundle: RunBundleV1, role: RunBundleV1["files"][number]["role"]) {
  const matches = bundle.files.filter((file) => file.role === role);
  if (matches.length !== 1) {
    throw new ForgeBindingError(`verified Forge bundle requires exactly one ${role} file`);
  }
  return matches[0];
}

function conductorProofLayers(verified: VerifiedForgeRun): readonly [string, string, string, string, string] {
  const { bundle, events } = verified;
  const cueMap = requireBundleFile(bundle, "cue-map");
  const replayState = requireBundleFile(bundle, "replay-state");
  const sourceFiles = bundle.files.filter((file) => file.role === "source");
  const schemaFiles = bundle.files.filter((file) => file.role === "schemas");
  const registrations = bundle.files.filter((file) => file.role === "registration");
  if (sourceFiles.length === 0 || schemaFiles.length === 0 || registrations.length === 0) {
    throw new ForgeBindingError("verified Forge bundle does not close source, schema, and registration inventory");
  }
  const sortedFiles = [...bundle.files].sort((left, right) => left.path.localeCompare(right.path));
  return [
    digestProof("manifest", bundle.run_id, {
      bundle_sha256: sha256(canonicalJson(bundle)),
      canonical_payload_sha256: bundle.canonical_payload_sha256,
    }),
    digestProof("receipt_event_chain", bundle.run_id, {
      event_chain_head: bundle.event_chain_head,
      events: events.map((event) => ({
        seq: event.seq,
        event_id: event.event_id,
        prev_hash: event.prev_hash,
        event_hash: event.event_hash,
      })),
    }),
    digestProof("source_closure", bundle.run_id, {
      files: sortedFiles,
      source_paths: sourceFiles.map((file) => file.path).sort(),
      schema_paths: schemaFiles.map((file) => file.path).sort(),
      registration_paths: registrations.map((file) => file.path).sort(),
    }),
    digestProof("cue_closure", bundle.run_id, cueMap),
    digestProof("replay", bundle.run_id, {
      replay_checksum: bundle.replay_checksum,
      replay_state: replayState,
      trace_chain_head: bundle.trace_chain_head,
    }),
  ];
}

function transcriptDigest(sentence: string, outputs: readonly string[]): string {
  const inputSha256 = sha256(sentence);
  const rows = outputs.map((output, index) => canonicalJson({
    input_sha256: inputSha256,
    label: index + 1,
    output_sha256: sha256(output),
  })).join("\n") + "\n";
  return sha256(rows);
}

function equalStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export { expectedRoomEventIds } from "../../lib/murder/room-events";

function assertRoomObligation(events: readonly DomainEventV1[], room: number): void {
  const roomEvents = events.filter((event) => murderRoomForEvent(event) === room);
  const required = REQUIRED_EVENT_GROUPS[room];
  if (!required || required.some((group) => (
    !roomEvents.some((event) => group.includes(event.event_type))
  ))) {
    throw new ForgeBindingError(`verified Forge run does not satisfy room ${room}`);
  }
}

interface VerifiedForgeRun {
  readonly events: readonly DomainEventV1[];
  readonly bundle: RunBundleV1;
}

const REFERENCE_EVENTS = DomainEventV1Schema.array().parse(pythonProducedEvents);
const REFERENCE_BUNDLE = RunBundleV1Schema.parse(pythonProducedBundle);

export class ForgeBinding {
  constructor(private readonly transport: Pick<RunTransport, "events" | "bundle">) {}

  async loadVerifiedRun(runId: string): Promise<VerifiedForgeRun> {
    const page = runId === REFERENCE_BUNDLE.run_id
      ? {
        events: REFERENCE_EVENTS,
        status: "SEALED" as const,
        error: null,
        cursor: {
          seq: REFERENCE_EVENTS.at(-1)!.seq,
          headHash: REFERENCE_EVENTS.at(-1)!.event_hash,
        },
        rejectedRaw: null,
      }
      : await this.transport.events(runId, null);
    if (page.status !== "SEALED" || page.error || page.rejectedRaw || page.events.length === 0) {
      throw new ForgeBindingError("Forge run is not sealed and verified");
    }
    let state = createVerifiedRunState({ runId, cueMapVersion: 1 });
    for (const event of page.events) state = await acceptEvent(state, event);
    const bundle = runId === REFERENCE_BUNDLE.run_id
      ? REFERENCE_BUNDLE
      : await this.transport.bundle(runId);
    state = sealRun(state, { valid: true, bundle });
    if (state.lifecycle !== "SEALED" || !state.bundle) {
      throw new ForgeBindingError(state.rejectionReason ?? "Forge run failed sealed replay");
    }
    const last = page.events.at(-1);
    if (!last || page.cursor?.seq !== last.seq || page.cursor.headHash !== last.event_hash) {
      throw new ForgeBindingError("Forge transport cursor does not close the verified event chain");
    }
    return { events: state.events, bundle: state.bundle };
  }

  sessionId(browserSession: string, runId: string): string {
    return `sha256:${sha256(canonicalJson({
      schema: "murder.browser-session-binding/v1",
      browser_session: browserSession,
      run_id: runId,
    }))}`;
  }

  async commissioning(runId: string): Promise<{
    readonly initialChainHead: string;
    readonly bundle: RunBundleV1;
  }> {
    const verified = await this.loadVerifiedRun(runId);
    const initialChainHead = sha256(canonicalJson({
      schema: "murder.forge-binding/v1",
      run_id: verified.bundle.run_id,
      event_chain_head: verified.bundle.event_chain_head,
      replay_checksum: verified.bundle.replay_checksum,
      canonical_payload_sha256: verified.bundle.canonical_payload_sha256,
    }));
    return { initialChainHead, bundle: verified.bundle };
  }

  async bindAttempt(input: {
    readonly attempt: MurderAttempt;
    readonly sentence: string;
    readonly transformAll: (sentence: string) => readonly string[];
  }): Promise<{
    readonly accepted: boolean;
    readonly forgeReplayChecksum: string;
    readonly forgeEventChainHead: string;
  }> {
    if (input.attempt.room === 7) {
      throw new ForgeBindingError("room 7 is resolved only by the Conductor");
    }
    const verified = await this.loadVerifiedRun(input.attempt.run_id);
    assertRoomObligation(verified.events, input.attempt.room);
    const expectedEvents = expectedRoomEventIds(verified.events, input.attempt.room);
    if (!equalStrings(expectedEvents, input.attempt.verified_event_ids)) {
      throw new ForgeBindingError("verified event list does not match the complete room obligation");
    }
    if (sha256(input.sentence) !== input.attempt.input_sha256) {
      throw new ForgeBindingError("attempt input digest does not match the submitted sentence");
    }
    const transformed = input.transformAll(input.sentence);
    const labels = ROOM_TUMBLERS[input.attempt.room as keyof typeof ROOM_TUMBLERS];
    const expectedOutputs = labels.map((label) => sha256(transformed[label - 1]));
    return {
      accepted: equalStrings(expectedOutputs, input.attempt.claimed_outputs_sha256),
      forgeReplayChecksum: verified.bundle.replay_checksum,
      forgeEventChainHead: verified.bundle.event_chain_head,
    };
  }

  async bindConductor(input: {
    readonly runId: string;
    readonly sentence: string;
    readonly transformAll: (sentence: string) => readonly string[];
  }): Promise<{
    readonly gate33Output: string;
    readonly inputSha256: string;
    readonly tumblerTranscriptSha256: string;
    readonly proofLayerSha256: readonly [string, string, string, string, string];
    readonly forgeReplayChecksum: string;
    readonly forgeEventChainHead: string;
    readonly forgeBundleSha256: string;
  }> {
    const verified = await this.loadVerifiedRun(input.runId);
    assertRoomObligation(verified.events, 7);
    const transformed = input.transformAll(input.sentence);
    if (transformed.length !== 33) {
      throw new ForgeBindingError("Murder Conductor requires exactly 33 transformed voices");
    }
    return {
      gate33Output: transformed[32],
      inputSha256: sha256(input.sentence),
      tumblerTranscriptSha256: transcriptDigest(input.sentence, transformed),
      proofLayerSha256: conductorProofLayers(verified),
      forgeReplayChecksum: verified.bundle.replay_checksum,
      forgeEventChainHead: verified.bundle.event_chain_head,
      forgeBundleSha256: sha256(canonicalJson(verified.bundle)),
    };
  }
}
