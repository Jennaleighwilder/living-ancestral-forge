"use client";

import { useEffect, useMemo, useState } from "react";

import {
  ConductorReceiptSchema,
  MurderRecoveryReceiptSchema,
  MurderRoomReceiptSchema,
  MurderSessionSchema,
  SignedMurderReceiptSchema,
  MurderVerificationKeySchema,
  SensoryRenderReceiptSchema,
  ROOM_TUMBLERS,
  type ConductorReceipt,
  type MurderAttempt,
  type MurderRecoveryReceipt,
  type MurderRoomReceipt,
  type MurderSession,
  type SignedMurderReceipt,
  type MurderVerificationKey,
  type SensoryRenderReceipt,
} from "../../lib/murder/contracts";
import type { MediaBus } from "../../lib/audio/media-bus";
import { expectedMurderSensoryAssets } from "../../lib/media/cue-registry";
import { resolveMurderCue, type MurderCuePlan } from "../../lib/murder/cue-resolver";
import { verifyMurderReceipt } from "../../lib/murder/verify-receipt";
import { loadBrowserMurderKernel } from "../../lib/murder/wasm-loader";
import { roomContract, type RoomNumber } from "../room/room-contracts";
import { Conductor } from "./Conductor";
import { LockjawRecovery } from "./LockjawRecovery";
import { MurderRoom } from "./MurderRoom";
import { MurderSensoryStage } from "./MurderSensoryStage";
import type { MirrorPresealEvidence } from "../mirror/MirrorGiftForge";

const DEFAULT_SENTENCE = "Four silver rivers cross four old valleys before sunrise.";

export interface MurderCabinetTransport {
  commission(runId: string, browserSession: string): Promise<{
    readonly session: MurderSession;
    readonly verificationKey: MurderVerificationKey;
    readonly receipts: readonly SignedMurderReceipt[];
    readonly sensoryReceipts: readonly SensoryRenderReceipt[];
  }>;
  attempt(
    sessionId: string,
    browserSession: string,
    sentence: string,
    attempt: MurderAttempt,
  ): Promise<{ readonly session: MurderSession; readonly receipt: MurderRoomReceipt }>;
  recover(
    sessionId: string,
    browserSession: string,
    request: { readonly run_id: string; readonly prior_chain_head: string; readonly pattern: readonly ["C", "E", "G"] },
  ): Promise<{ readonly session: MurderSession; readonly receipt: MurderRecoveryReceipt }>;
  conduct(
    sessionId: string,
    browserSession: string,
    request: Record<string, unknown>,
  ): Promise<{ readonly session: MurderSession; readonly receipt: ConductorReceipt }>;
  render(
    sessionId: string,
    browserSession: string,
    request: Record<string, unknown>,
  ): Promise<{ readonly receipt: SensoryRenderReceipt }>;
  artifact(
    sessionId: string,
    browserSession: string,
    request: Record<string, unknown>,
  ): Promise<{
    readonly href: string;
    readonly filename: string;
    readonly archiveSha256: string;
    readonly giftRootSha256: string;
    readonly custodyObjectSha256: string;
    readonly custodyReceiptId: string;
  }>;
}

async function responseJson(response: Response): Promise<unknown> {
  const body = await response.json() as { error?: unknown };
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : `Murder authority returned ${response.status}`);
  }
  return body;
}

function headers(browserSession: string): HeadersInit {
  return { "content-type": "application/json", "x-forge-session": browserSession };
}

export const fetchMurderCabinetTransport: MurderCabinetTransport = {
  async commission(runId, browserSession) {
    const body = await responseJson(await fetch("/api/murder/sessions", {
      method: "POST",
      headers: headers(browserSession),
      body: JSON.stringify({ run_id: runId }),
    })) as {
      session: unknown;
      verification_key: unknown;
      receipts: unknown;
      sensory_receipts: unknown;
    };
    return {
      session: MurderSessionSchema.parse(body.session),
      verificationKey: MurderVerificationKeySchema.parse(body.verification_key),
      receipts: SignedMurderReceiptSchema.array().parse(body.receipts),
      sensoryReceipts: SensoryRenderReceiptSchema.array().parse(body.sensory_receipts),
    };
  },
  async attempt(sessionId, browserSession, sentence, attempt) {
    const body = await responseJson(await fetch(`/api/murder/sessions/${sessionId}/attempts`, {
      method: "POST",
      headers: headers(browserSession),
      body: JSON.stringify({ sentence, attempt }),
    })) as { session: unknown; receipt: unknown };
    return {
      session: MurderSessionSchema.parse(body.session),
      receipt: MurderRoomReceiptSchema.parse(body.receipt),
    };
  },
  async recover(sessionId, browserSession, request) {
    const body = await responseJson(await fetch(`/api/murder/sessions/${sessionId}/recover`, {
      method: "POST",
      headers: headers(browserSession),
      body: JSON.stringify(request),
    })) as { session: unknown; receipt: unknown };
    return {
      session: MurderSessionSchema.parse(body.session),
      receipt: MurderRecoveryReceiptSchema.parse(body.receipt),
    };
  },
  async conduct(sessionId, browserSession, request) {
    const body = await responseJson(await fetch(`/api/murder/sessions/${sessionId}/conduct`, {
      method: "POST",
      headers: headers(browserSession),
      body: JSON.stringify(request),
    })) as { session: unknown; receipt: unknown };
    return {
      session: MurderSessionSchema.parse(body.session),
      receipt: ConductorReceiptSchema.parse(body.receipt),
    };
  },
  async render(sessionId, browserSession, request) {
    const body = await responseJson(await fetch(`/api/murder/sessions/${sessionId}/render`, {
      method: "POST",
      headers: headers(browserSession),
      body: JSON.stringify(request),
    })) as { receipt: unknown };
    return { receipt: SensoryRenderReceiptSchema.parse(body.receipt) };
  },
  async artifact(sessionId, browserSession, request) {
    const response = await fetch(`/api/murder/sessions/${sessionId}/artifact`, {
      method: "POST",
      headers: headers(browserSession),
      body: JSON.stringify(request),
    });
    if (!response.ok) {
      let message = `Final Murder gift authority returned ${response.status}`;
      try {
        const body = await response.json() as { error?: unknown };
        if (typeof body.error === "string") message = body.error;
      } catch {
        // The status remains the fail-closed diagnostic when the error body is not JSON.
      }
      throw new Error(message);
    }
    if (response.headers.get("x-helix-custody") !== "dual") {
      throw new Error("Final Murder gift response did not prove dual custody");
    }
    if (response.headers.get("content-type")?.split(";", 1)[0]
      !== "application/vnd.wrentech.wren-gift") {
      throw new Error("Final Murder gift response has the wrong artifact type");
    }
    const disposition = /^attachment; filename="([A-Za-z0-9._-]+\.wren-gift)"$/
      .exec(response.headers.get("content-disposition") ?? "");
    const archive = /^sha256:([0-9a-f]{64})$/
      .exec(response.headers.get("x-wren-gift-sha256") ?? "");
    const root = /^sha256:([0-9a-f]{64})$/
      .exec(response.headers.get("x-wren-gift-root") ?? "");
    const custodyObject = /^sha256:([0-9a-f]{64})$/
      .exec(response.headers.get("x-helix-object-sha256") ?? "");
    const custodyReceipt = /^sha256:([0-9a-f]{64})$/
      .exec(response.headers.get("x-helix-receipt-id") ?? "");
    if (!disposition || !archive || !root || !custodyObject || !custodyReceipt) {
      throw new Error("Final Murder gift response did not carry its signed download identity");
    }
    if (custodyObject[1] !== archive[1]) {
      throw new Error("Final Murder gift and Helix custody digests disagree");
    }
    const bytes = await response.arrayBuffer();
    const observed = await crypto.subtle.digest("SHA-256", bytes);
    const observedSha256 = Array.from(new Uint8Array(observed), (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (observedSha256 !== archive[1]) {
      throw new Error("Final Murder gift download digest did not verify");
    }
    const blob = new Blob([bytes], { type: "application/vnd.wrentech.wren-gift" });
    return {
      href: URL.createObjectURL(blob),
      filename: disposition[1],
      archiveSha256: archive[1],
      giftRootSha256: root[1],
      custodyObjectSha256: custodyObject[1],
      custodyReceiptId: custodyReceipt[1],
    };
  },
};

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function defaultTransform(sentence: string): Promise<readonly string[]> {
  const result = (await loadBrowserMurderKernel()).call<string[]>("transform_all", { sentence });
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

function nonce(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `attempt-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function assertBoundTransition(
  prior: MurderSession,
  next: MurderSession,
  receipt: MurderRoomReceipt,
): void {
  if (receipt.session_id !== prior.session_id
    || receipt.run_id !== prior.run_id
    || receipt.prior_chain_head !== prior.chain_head
    || receipt.chain_head !== next.chain_head
    || !/^[0-9a-f]{128}$/.test(receipt.signature)
    || (receipt.outcome === "ADMITTED" && !next.admitted_receipt_ids.includes(receipt.receipt_id))) {
    throw new Error("Murder authority returned an unbound room transition");
  }
}

async function verifyReconnectLedger(input: {
  readonly session: MurderSession;
  readonly receipts: readonly SignedMurderReceipt[];
  readonly sensoryReceipts: readonly SensoryRenderReceipt[];
  readonly verificationKey: MurderVerificationKey;
  readonly verifyReceipt: (
    receipt: Record<string, unknown>,
    verificationKey: MurderVerificationKey,
  ) => Promise<boolean>;
}): Promise<void> {
  const { session, receipts, sensoryReceipts, verificationKey, verifyReceipt } = input;
  let priorChain: string | null = null;
  for (const receipt of receipts) {
    if (receipt.session_id !== session.session_id
      || receipt.run_id !== session.run_id
      || (priorChain !== null && receipt.prior_chain_head !== priorChain)
      || !await verifyReceipt(receipt, verificationKey)) {
      throw new Error("Murder reconnect ledger did not verify");
    }
    priorChain = receipt.chain_head;
  }
  if ((receipts.length > 0 && priorChain !== session.chain_head)
    || receipts.filter((receipt): receipt is MurderRoomReceipt => (
      "attempt" in receipt && receipt.outcome === "ADMITTED"
    )).map((receipt) => receipt.receipt_id).join("\n") !== session.admitted_receipt_ids.join("\n")) {
    throw new Error("Murder reconnect ledger did not verify");
  }
  const authorityIds = new Set(receipts.map((receipt) => receipt.receipt_id));
  for (const receipt of sensoryReceipts) {
    if (receipt.session_id !== session.session_id
      || receipt.run_id !== session.run_id
      || !authorityIds.has(receipt.authority_receipt_id)
      || !await verifyReceipt(receipt, verificationKey)) {
      throw new Error("Murder reconnect ledger did not verify");
    }
  }
}

function AdmittedShell({ room, onInspect, sensory, children }: Readonly<{
  room: RoomNumber;
  onInspect?: (room: number) => void;
  sensory?: React.ReactNode;
  children: React.ReactNode;
}>) {
  const contract = roomContract(room);
  return (
    <section
      className="murder-admitted-shell"
      role="region"
      aria-label={`Admitted Murder room ${contract.numeral}: ${contract.name}`}
    >
      <header>
        <span>{contract.numeral}</span>
        <div><p>{contract.verb} · SIGNED</p><h3>{contract.name}</h3></div>
        {onInspect ? <button type="button" onClick={() => onInspect(room)}>Inspect receipt bench</button> : null}
      </header>
      {sensory}
      <div className="murder-smaller-door">{children}</div>
    </section>
  );
}

function nestAdmitted(
  admittedCount: number,
  active: React.ReactNode,
  sensory: Readonly<Partial<Record<RoomNumber, React.ReactNode>>>,
  onInspect?: (room: number) => void,
): React.ReactNode {
  let nested = active;
  for (let room = admittedCount; room >= 1; room -= 1) {
    nested = <AdmittedShell key={room} room={room as RoomNumber} onInspect={onInspect} sensory={sensory[room as RoomNumber]}>{nested}</AdmittedShell>;
  }
  return nested;
}

export function MurderCabinet({
  runId,
  browserSession,
  verifiedEventIdsByRoom,
  sensoryEventsByRoom = {},
  mediaBus,
  mirrorPreseal = null,
  transport = fetchMurderCabinetTransport,
  transformSentence = defaultTransform,
  verifyReceipt = verifyMurderReceipt,
  onInspectShell,
}: Readonly<{
  runId: string;
  browserSession: string | null;
  verifiedEventIdsByRoom: Readonly<Partial<Record<RoomNumber, readonly string[]>>>;
  sensoryEventsByRoom?: Readonly<Partial<Record<RoomNumber, {
    readonly event_id: string;
    readonly event_type: string;
    readonly cue_id: string;
  }>>>;
  mediaBus?: MediaBus;
  mirrorPreseal?: MirrorPresealEvidence | null;
  transport?: MurderCabinetTransport;
  transformSentence?: (sentence: string) => Promise<readonly string[]>;
  verifyReceipt?: (
    receipt: Record<string, unknown>,
    verificationKey: MurderVerificationKey,
  ) => Promise<boolean>;
  onInspectShell?: (room: number) => void;
}>) {
  const [session, setSession] = useState<MurderSession | null>(null);
  const [verificationKey, setVerificationKey] = useState<MurderVerificationKey | null>(null);
  const [receiptLedger, setReceiptLedger] = useState<readonly SignedMurderReceipt[]>([]);
  const [conductorReceipt, setConductorReceipt] = useState<ConductorReceipt | null>(null);
  const [sentence, setSentence] = useState(DEFAULT_SENTENCE);
  const [outputs, setOutputs] = useState<readonly string[] | null>(null);
  const [aligned, setAligned] = useState<ReadonlySet<number>>(() => new Set());
  const [scrambleCommitment, setScrambleCommitment] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<MurderRoomReceipt["outcome"] | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [artifactDownload, setArtifactDownload] = useState<Readonly<{
    href: string;
    filename: string;
    archiveSha256: string;
    giftRootSha256: string;
    custodyObjectSha256: string;
    custodyReceiptId: string;
  }> | null>(null);
  const [sensoryByRoom, setSensoryByRoom] = useState<Readonly<Partial<Record<RoomNumber, {
    readonly plan: MurderCuePlan;
    readonly authorityReceipt: MurderRoomReceipt;
    readonly renderReceipt: SensoryRenderReceipt | null;
    readonly error: string | null;
    readonly pending: boolean;
  }>>>>({});

  useEffect(() => {
    const stored = window.sessionStorage.getItem(`living-forge-murder-seed-v1:${runId}`);
    setSentence(stored && stored.length <= 4_096 ? stored : DEFAULT_SENTENCE);
  }, [runId]);

  useEffect(() => {
    if (!browserSession) return;
    let live = true;
    setBusy(true);
    setError(null);
    void transport.commission(runId, browserSession)
      .then(async (next) => {
        if (!live) return;
        const resumedSession = MurderSessionSchema.parse(next.session);
        const resumedKey = MurderVerificationKeySchema.parse(next.verificationKey);
        const resumedReceipts = SignedMurderReceiptSchema.array().parse(next.receipts);
        const resumedSensory = SensoryRenderReceiptSchema.array().parse(next.sensoryReceipts);
        await verifyReconnectLedger({
          session: resumedSession,
          receipts: resumedReceipts,
          sensoryReceipts: resumedSensory,
          verificationKey: resumedKey,
          verifyReceipt,
        });
        if (!live) return;
        setReceiptLedger(resumedReceipts);
        setConductorReceipt(
          [...resumedReceipts].reverse().find(
            (receipt): receipt is ConductorReceipt => "verdict" in receipt,
          ) ?? null,
        );
        setSession(resumedSession);
        setVerificationKey(resumedKey);
      })
      .catch((reason: unknown) => { if (live) setError(reason instanceof Error ? reason.message : "Murder commission failed"); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [browserSession, runId, transport, verifyReceipt]);

  useEffect(() => () => {
    if (artifactDownload?.href.startsWith("blob:") && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(artifactDownload.href);
    }
  }, [artifactDownload]);

  const admittedCount = session?.admitted_receipt_ids.length ?? 0;
  const room = session?.active_room as RoomNumber | null | undefined;
  const eventIds = useMemo(() => room ? verifiedEventIdsByRoom[room] ?? [] : [], [room, verifiedEventIdsByRoom]);

  const wind = async () => {
    setBusy(true);
    setError(null);
    try {
      const transformed = await transformSentence(sentence);
      if (transformed.length !== 33) throw new Error("Murder kernel did not return all 33 voices");
      setOutputs(transformed);
      setAligned(new Set());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The cylinder could not resolve the sentence");
    } finally {
      setBusy(false);
    }
  };

  const updateSentence = (value: string) => {
    setSentence(value);
    window.sessionStorage.setItem(`living-forge-murder-seed-v1:${runId}`, value);
    setOutputs(null);
    setAligned(new Set());
  };

  const finalizeSensory = async (
    sensoryRoom: RoomNumber,
    authorityReceipt: MurderRoomReceipt,
    plan: MurderCuePlan,
  ) => {
    if (!browserSession || !verificationKey) return;
    setSensoryByRoom((current) => ({
      ...current,
      [sensoryRoom]: { ...current[sensoryRoom]!, pending: true, error: null },
    }));
    try {
      const result = await transport.render(authorityReceipt.session_id, browserSession, {
        run_id: authorityReceipt.run_id,
        authority_receipt_id: authorityReceipt.receipt_id,
        source_event: { event_id: plan.event_id, event_type: plan.event_type },
        cue_state: plan.cue_state,
        cue_id: plan.cue_id,
        audio_assets: plan.audio_assets.map((asset) => ({ asset_id: asset.asset_id, sha256: asset.sha256 })),
        video_assets: plan.video_assets.map((asset) => ({ asset_id: asset.asset_id, sha256: asset.sha256 })),
      });
      const renderReceipt = SensoryRenderReceiptSchema.parse(result.receipt);
      if (!await verifyReceipt(renderReceipt, verificationKey)
        || renderReceipt.authority_receipt_id !== authorityReceipt.receipt_id
        || renderReceipt.event_id !== plan.event_id
        || renderReceipt.asset_manifest_sha256 !== plan.asset_manifest_sha256
        || renderReceipt.unlock_authority !== false) {
        throw new Error("sensory render receipt did not verify against the admitted cue plan");
      }
      setSensoryByRoom((current) => ({
        ...current,
        [sensoryRoom]: { ...current[sensoryRoom]!, renderReceipt, pending: false, error: null },
      }));
    } catch (reason) {
      setSensoryByRoom((current) => ({
        ...current,
        [sensoryRoom]: {
          ...current[sensoryRoom]!,
          pending: false,
          error: reason instanceof Error ? reason.message : "sensory receipt failed",
        },
      }));
    }
  };

  const prepareSensory = async (sensoryRoom: RoomNumber, authorityReceipt: MurderRoomReceipt) => {
    if (!verificationKey) return;
    const source = sensoryEventsByRoom[sensoryRoom];
    if (!source) return;
    try {
      const expected = expectedMurderSensoryAssets({
        room: sensoryRoom,
        cueState: "ADMITTED",
        cueId: source.cue_id,
        eventType: source.event_type,
      });
      const plan = await resolveMurderCue({
        receipt: authorityReceipt,
        source_event: { event_id: source.event_id, event_type: source.event_type },
        cue_state: "ADMITTED",
        cue_id: source.cue_id,
        audio_assets: expected.filter((asset) => asset.kind !== "film").map((asset) => ({ asset_id: asset.asset_id, sha256: asset.sha256 })),
        video_assets: expected.filter((asset) => asset.kind === "film").map((asset) => ({ asset_id: asset.asset_id, sha256: asset.sha256 })),
      }, verificationKey);
      setSensoryByRoom((current) => ({
        ...current,
        [sensoryRoom]: {
          plan,
          authorityReceipt,
          renderReceipt: null,
          error: null,
          pending: false,
        },
      }));
      if (plan.availability === "MISSING_OPTIONAL") {
        await finalizeSensory(sensoryRoom, authorityReceipt, plan);
      }
    } catch (reason) {
      setError(reason instanceof Error ? `Sensory binding defect: ${reason.message}` : "Sensory binding defect");
    }
  };

  const submit = async () => {
    if (!session || !room || !outputs || !browserSession || !verificationKey) return;
    if (room === 7) return;
    if (eventIds.length === 0) {
      setError("The verified Forge run has not admitted this room's event slice");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const labels = ROOM_TUMBLERS[room];
      const selected = labels.map((label) => aligned.has(label) ? outputs[label - 1] : `${outputs[label - 1]}~`);
      const attempt = {
        schema: "murder.attempt/v1",
        session_id: session.session_id,
        run_id: session.run_id,
        room,
        attempt: session.strikes[room - 1] + 1,
        nonce: nonce(),
        prior_chain_head: session.chain_head,
        input_sha256: await sha256(sentence),
        claimed_outputs_sha256: await Promise.all(selected.map(sha256)),
        verified_event_ids: [...eventIds],
      } as MurderAttempt;
      const result = await transport.attempt(session.session_id, browserSession, sentence, attempt);
      const next = MurderSessionSchema.parse(result.session);
      const receipt = MurderRoomReceiptSchema.parse(result.receipt);
      assertBoundTransition(session, next, receipt);
      if (!await verifyReceipt(receipt, verificationKey)) {
        throw new Error("Murder receipt signature did not verify");
      }
      setSession(next);
      setReceiptLedger((current) => [...current, receipt]);
      setOutcome(receipt.outcome);
      if (receipt.outcome === "ADMITTED") {
        setOutputs(null);
        setAligned(new Set());
        setScrambleCommitment(null);
        await prepareSensory(room, receipt);
      } else {
        setAligned(new Set());
        setScrambleCommitment(receipt.scramble_commitment_sha256);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The room refused the transition");
    } finally {
      setBusy(false);
    }
  };

  const recover = async () => {
    if (!session || !browserSession || !verificationKey) return;
    setBusy(true);
    setError(null);
    try {
      const result = await transport.recover(session.session_id, browserSession, {
        run_id: session.run_id,
        prior_chain_head: session.chain_head,
        pattern: ["C", "E", "G"],
      });
      const next = MurderSessionSchema.parse(result.session);
      const receipt = MurderRecoveryReceiptSchema.parse(result.receipt);
      if (receipt.prior_chain_head !== session.chain_head
        || receipt.chain_head !== next.chain_head
        || receipt.strikes_preserved < 3) {
        throw new Error("Murder authority returned an unbound recovery");
      }
      if (!await verifyReceipt(receipt, verificationKey)) {
        throw new Error("Murder recovery signature did not verify");
      }
      setSession(next);
      setReceiptLedger((current) => [...current, receipt]);
      setRecoveryNotice(true);
      setOutcome(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "LOCKJAW recovery failed");
    } finally {
      setBusy(false);
    }
  };

  const conduct = async () => {
    if (!session || !browserSession || !verificationKey || !mirrorPreseal) return;
    const roomReceiptIds = session.admitted_receipt_ids;
    if (session.active_room !== 7
      || roomReceiptIds.length !== 6
      || mirrorPreseal.request.run_id !== session.run_id) {
      setError("The Conductor pre-seal does not belong to this six-room chain");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await transport.conduct(session.session_id, browserSession, {
        run_id: session.run_id,
        sentence,
        prior_chain_head: session.chain_head,
        room_receipt_ids: roomReceiptIds,
        mirror_dossier_sha256: mirrorPreseal.mirrorDossierSha256,
        gift_manifest_sha256: mirrorPreseal.giftManifestSha256,
        mirror_preseal: mirrorPreseal.request,
      });
      const next = MurderSessionSchema.parse(result.session);
      const receipt = ConductorReceiptSchema.parse(result.receipt);
      if (receipt.session_id !== session.session_id
        || receipt.run_id !== session.run_id
        || receipt.prior_chain_head !== session.chain_head
        || receipt.chain_head !== next.chain_head
        || receipt.mirror_dossier_sha256 !== mirrorPreseal.mirrorDossierSha256
        || receipt.gift_manifest_sha256 !== mirrorPreseal.giftManifestSha256
        || receipt.room_receipt_ids.join("\n") !== roomReceiptIds.join("\n")
        || !await verifyReceipt(receipt, verificationKey)) {
        throw new Error("Murder Conductor receipt did not verify against the pre-seal");
      }
      setReceiptLedger((current) => [...current, receipt]);
      setConductorReceipt(receipt);
      setSession(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Murder Conductor failed");
    } finally {
      setBusy(false);
    }
  };

  const assembleArtifact = async () => {
    if (!session || !browserSession || !mirrorPreseal || session.state !== "SEALED") return;
    setBusy(true);
    setError(null);
    try {
      const download = await transport.artifact(session.session_id, browserSession, {
        run_id: session.run_id,
        sentence,
        mirror_preseal: mirrorPreseal.request,
      });
      setArtifactDownload(download);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Final Murder gift assembly failed");
    } finally {
      setBusy(false);
    }
  };

  if (!browserSession) {
    return <section className="murder-cabinet murder-awaiting" aria-label="Murder Lock Russian-doll cabinet"><p>Waiting for the private browser-session key.</p></section>;
  }
  if (!session) {
    return (
      <section className="murder-cabinet murder-awaiting" aria-label="Murder Lock Russian-doll cabinet">
        <p>{busy ? "Commissioning the first signed room…" : error ?? "The cabinet is withheld."}</p>
      </section>
    );
  }

  let active: React.ReactNode;
  if (session.state === "LOCKJAW") {
    active = <LockjawRecovery busy={busy} onRecover={recover} />;
  } else if (room === 7) {
    active = (
      <Conductor
        ready={Boolean(mirrorPreseal) && session.admitted_receipt_ids.length === 6}
        busy={busy}
        verdict={conductorReceipt?.verdict}
        onOpenMirror={onInspectShell ? () => onInspectShell(7) : undefined}
        onConduct={() => void conduct()}
      />
    );
  } else if (room) {
    active = (
      <MurderRoom
        room={room}
        sentence={sentence}
        outputs={outputs}
        aligned={aligned}
        scrambleCommitment={scrambleCommitment}
        busy={busy}
        error={error}
        onSentenceChange={updateSentence}
        onWind={() => void wind()}
        onTurn={(label) => setAligned((current) => {
          const next = new Set(current);
          if (next.has(label)) next.delete(label); else next.add(label);
          return next;
        })}
        onSubmit={() => void submit()}
      />
    );
  } else {
    active = (
      <div className="murder-artifact-heart" role="region" aria-label="Sealed Murder artifact heart">
        <span aria-hidden="true">✤</span>
        <strong role="status">{conductorReceipt?.verdict ?? "SEALED"}</strong>
        <small>The signed Conductor receipt is ready for final artifact assembly.</small>
        <button type="button" disabled={busy || !mirrorPreseal} onClick={() => void assembleArtifact()}>
          Assemble the final .wren-gift
        </button>
        {artifactDownload ? (
          <>
            <a href={artifactDownload.href} download={artifactDownload.filename}>Download {artifactDownload.filename}</a>
            <small><code>sha256:{artifactDownload.archiveSha256}</code></small>
            <small><code>dual-custody:{artifactDownload.custodyReceiptId}</code></small>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <section
      className="murder-cabinet"
      aria-label="Murder Lock Russian-doll cabinet"
      data-state={session.state}
      data-active-room={room ?? "sealed"}
      data-receipt-count={receiptLedger.length}
    >
      <header className="murder-cabinet-heading">
        <div><p>FULL MURDER · 33 VOICES</p><h2>A room inside its own receipt.</h2></div>
        <dl><div><dt>Chain</dt><dd><code>{session.chain_head}</code></dd></div><div><dt>Strikes</dt><dd>{session.strikes.join(" · ")}</dd></div></dl>
      </header>
      {outcome ? <p className={`murder-outcome outcome-${outcome.toLowerCase()}`} role="status" aria-label="Murder room outcome">{outcome}</p> : null}
      {recoveryNotice ? <p className="murder-recovery-notice" role="status">Three strikes remain in the ledger.</p> : null}
      <div className="murder-nesting-well">
        {nestAdmitted(admittedCount, active, Object.fromEntries(
          Object.entries(sensoryByRoom).map(([key, value]) => {
            const sensoryRoom = Number(key) as RoomNumber;
            return [sensoryRoom, value ? (
              <MurderSensoryStage
                key={key}
                plan={value.plan}
                receipt={value.renderReceipt}
                mediaBus={mediaBus}
                error={value.error}
                onRendered={() => {
                  if (!value.pending && !value.renderReceipt && !value.error) {
                    void finalizeSensory(sensoryRoom, value.authorityReceipt, value.plan);
                  }
                }}
              />
            ) : null];
          }),
        ) as Partial<Record<RoomNumber, React.ReactNode>>, onInspectShell)}
      </div>
      {error && session.state === "LOCKJAW" ? <p className="murder-error" role="alert">{error}</p> : null}
      {error && session.state !== "LOCKJAW" ? <p className="murder-error" role="alert">{error}</p> : null}
    </section>
  );
}
