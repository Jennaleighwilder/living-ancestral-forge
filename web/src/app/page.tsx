"use client";

import { useEffect, useRef, useState } from "react";

import { FieldBook } from "../components/FieldBook";
import { AudioControls } from "../components/audio/AudioControls";
import { FeedRitual } from "../components/feed/FeedRitual";
import { RunStatus, type InstrumentMode } from "../components/feed/RunStatus";
import { ResearchWalkthroughLink } from "../components/meeting/ResearchWalkthroughLink";
import { MirrorGiftForge, type MirrorPresealEvidence } from "../components/mirror/MirrorGiftForge";
import { ReplayControls } from "../components/replay/ReplayControls";
import { referenceEvidence } from "../lib/evidence/reference-evidence";
import {
  allowAutoplay,
  bindMediaBusChecksum,
  changeMediaBusRun,
  createMediaBus,
  muteMediaBus,
  scheduleEventAccent,
} from "../lib/audio/media-bus";
import { roomMovementRegistry } from "../lib/audio/room-movement-registry";
import { verifyEvidenceSeal } from "../lib/evidence/verify-seal";
import {
  bindMirrorSessionAnswer,
  mirrorSessionComplete,
  type MirrorSessionAnswers,
} from "../lib/mirror/session";
import type {
  CounterfactualRequest,
  EvidenceCorpus,
  SealedEvidenceEnvelope,
} from "../lib/evidence/types";
import {
  pythonProducedBundle,
  pythonProducedEvidenceEnvelope,
  pythonProducedEvents,
} from "../lib/schemas/fixtures";
import {
  FeedRequestV1Schema,
  type FeedRequestV1,
  type RunBundleV1,
} from "../lib/schemas/forge";
import {
  acceptEvent,
  changeTab,
  createVerifiedRunState,
  rejectRun,
  resolveRequestedSelection,
  sealRun,
  setPresentationCursor,
  type FieldBookTab,
  type RequestedSelection,
  type VerifiedRunState,
} from "../lib/run-store/reducer";
import {
  verifyStatelessRun,
  type StatelessRunResponse,
} from "../lib/run-store/stateless-run";

const REFERENCE_RUN_ID = pythonProducedEvents[0].run_id;
const REFERENCE_DOWNLOAD = "/reference/seed-33-forge-bundle.zip";
const REFERENCE_REQUEST = FeedRequestV1Schema.parse({
  seed: (pythonProducedEvents[0].payload as Record<string, unknown>).seed,
  narrative_focus: (pythonProducedEvents[0].payload as Record<string, unknown>).narrative_focus,
});
const STATELESS_FORGE = process.env.NEXT_PUBLIC_STATELESS_FORGE === "1";

function emptyState(runId: string = REFERENCE_RUN_ID): VerifiedRunState {
  return createVerifiedRunState({ runId, cueMapVersion: 1 });
}

function withheldEvidence(runId: string): EvidenceCorpus {
  return {
    receipts: [],
    report: {},
    claims: {
      run_id: runId,
      schema: "ancestral_program_forge_claims/v1",
      claims: [],
    },
    replayState: null,
    sourceInventory: {},
    sourceFiles: {},
    heldoutCommitments: {},
    heldoutDisclosure: {},
    traceBatch: [],
  };
}

async function buildReferenceState(requested: UrlRequest | null): Promise<{
  readonly state: VerifiedRunState;
  readonly semanticSealEventId: string | null;
  readonly semanticSealEventHash: string | null;
}> {
  let next = emptyState();
  for (const event of pythonProducedEvents) next = await acceptEvent(next, event);
  const verification = await verifyEvidenceSeal(
    next,
    pythonProducedBundle,
    pythonProducedEvidenceEnvelope as unknown as SealedEvidenceEnvelope,
  );
  next = sealRun(next, verification);
  return {
    state: requested ? applyUrlRequest(next, requested) : next,
    semanticSealEventId: verification.semanticSealEventId,
    semanticSealEventHash: verification.semanticSealEventHash,
  };
}

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `request failed with ${response.status}`);
  return body;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

interface EventPageResponse {
  readonly events: readonly unknown[];
  readonly status: "QUEUED" | "COMPUTING" | "SEALED" | "FAILED";
  readonly cursor: { readonly seq: number; readonly head: string } | null;
  readonly error?: string;
  readonly rejectedRaw?: unknown;
}

const FIELD_TABS: readonly FieldBookTab[] = ["Room", "Trace", "Evidence", "Experiments", "Specimen"];
const CAUSAL_FOCI = new Set(["Forward", "Reverse", "Lateral", "Recursive"]);

interface UrlRequest {
  readonly runId: string | null;
  readonly tab: FieldBookTab | null;
  readonly selection: RequestedSelection;
  readonly feedRequest: FeedRequestV1 | null;
}

function parseUrlRequest(url: URL): UrlRequest {
  const tabValue = url.searchParams.get("tab");
  const tab = FIELD_TABS.find((candidate) => candidate === tabValue) ?? null;
  const shellValue = Number(url.searchParams.get("shell"));
  const focusValue = url.searchParams.get("focus");
  const feedSeed = url.searchParams.get("feed_seed");
  const feedStrategy = url.searchParams.get("feed_strategy");
  const parsedFeed = FeedRequestV1Schema.safeParse({
    seed: feedSeed === null ? null : Number(feedSeed),
    narrative_focus: feedStrategy,
  });
  return {
    runId: url.searchParams.get("run"),
    tab,
    feedRequest: parsedFeed.success ? parsedFeed.data : null,
    selection: {
      eventId: url.searchParams.get("event"),
      creatureId: url.searchParams.get("creature"),
      shell: Number.isInteger(shellValue) && shellValue >= 1 && shellValue <= 7 ? shellValue : null,
      causalFocus: focusValue && CAUSAL_FOCI.has(focusValue) ? focusValue : null,
      claimId: url.searchParams.get("claim"),
    },
  };
}

function applyUrlRequest(state: VerifiedRunState, request: UrlRequest): VerifiedRunState {
  const selected = resolveRequestedSelection(state, request.selection);
  return request.tab ? changeTab(selected, request.tab) : selected;
}

function writeUrlState(state: VerifiedRunState, feedRequest: FeedRequestV1 | null): void {
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set("run", state.runId);
  if (feedRequest) {
    url.searchParams.set("feed_seed", String(feedRequest.seed));
    url.searchParams.set("feed_strategy", feedRequest.narrative_focus);
  }
  const selection = state.selection;
  if (selection.eventId) url.searchParams.set("event", selection.eventId);
  if (selection.creatureId) url.searchParams.set("creature", selection.creatureId);
  if (selection.shell !== null) url.searchParams.set("shell", String(selection.shell));
  if (selection.causalFocus) url.searchParams.set("focus", selection.causalFocus);
  if (selection.claimId) url.searchParams.set("claim", selection.claimId);
  if (selection.tab !== "Room") url.searchParams.set("tab", selection.tab);
  window.history.replaceState(null, "", url);
}

export default function ForgeInstrumentShell() {
  const [state, setState] = useState<VerifiedRunState>(() => emptyState());
  const [evidence, setEvidence] = useState<EvidenceCorpus>(referenceEvidence);
  const [mode, setMode] = useState<InstrumentMode>("REPLAY");
  const [feedError, setFeedError] = useState<string | null>(null);
  const [rejectedRaw, setRejectedRaw] = useState<unknown>(null);
  const [activeRequest, setActiveRequest] = useState<FeedRequestV1 | null>(null);
  const [downloadHref, setDownloadHref] = useState<string | null>(REFERENCE_DOWNLOAD);
  const [mirrorConsent, setMirrorConsent] = useState(false);
  const [mirrorAnswers, setMirrorAnswers] = useState<MirrorSessionAnswers>({});
  const [mirrorSemanticSealEventId, setMirrorSemanticSealEventId] = useState<string | null>(null);
  const [mirrorSemanticSealEventHash, setMirrorSemanticSealEventHash] = useState<string | null>(null);
  const [mirrorPreseal, setMirrorPreseal] = useState<MirrorPresealEvidence | null>(null);
  const [mediaBus, setMediaBus] = useState(() => createMediaBus({
    runId: REFERENCE_RUN_ID,
    worldChecksum: pythonProducedBundle.replay_checksum,
    autoplayAllowed: false,
  }));
  const generationRef = useRef(0);
  const sessionRef = useRef<string | null>(null);
  const [browserSession, setBrowserSession] = useState<string | null>(null);

  const ensureBrowserSession = () => {
    if (sessionRef.current) return sessionRef.current;
    const storageKey = "living-forge-browser-session-v1";
    const stored = window.sessionStorage.getItem(storageKey);
    const value = stored && /^[A-Za-z0-9._:-]{8,128}$/.test(stored)
      ? stored
      : window.crypto.randomUUID();
    window.sessionStorage.setItem(storageKey, value);
    sessionRef.current = value;
    setBrowserSession(value);
    return value;
  };

  const resetMirrorSession = () => {
    setMirrorConsent(false);
    setMirrorAnswers({});
    setMirrorPreseal(null);
    setMirrorSemanticSealEventId(null);
    setMirrorSemanticSealEventHash(null);
  };

  const showReferenceReplay = async (requested: UrlRequest | null = null) => {
    const generation = ++generationRef.current;
    setMode("REPLAY");
    setFeedError(null);
    setRejectedRaw(null);
    setActiveRequest(REFERENCE_REQUEST);
    resetMirrorSession();
    setDownloadHref(REFERENCE_DOWNLOAD);
    setEvidence(referenceEvidence);
    const verified = await buildReferenceState(requested);
    if (generation === generationRef.current) {
      setState(verified.state);
      setMirrorSemanticSealEventId(verified.semanticSealEventId);
      setMirrorSemanticSealEventHash(verified.semanticSealEventHash);
    }
  };

  const consumeRun = async (
    runId: string,
    generation: number,
    startingState: VerifiedRunState,
  ) => {
    let next = startingState;
    let transientFailures = 0;
    try {
      for (;;) {
        if (generation !== generationRef.current) return;
        const verifiedHead = next.events.at(-1);
        const query = verifiedHead
          ? `?seq=${verifiedHead.seq}&head=${encodeURIComponent(verifiedHead.event_hash)}`
          : "";
        let page: EventPageResponse;
        try {
          page = await responseJson<EventPageResponse>(
            await fetch(`/api/runs/${runId}/events${query}`, { cache: "no-store" }),
          );
          transientFailures = 0;
        } catch (error) {
          transientFailures += 1;
          if (transientFailures > 3) throw error;
          await wait(100 * transientFailures);
          continue;
        }
        if (generation !== generationRef.current) return;
        if (page.status === "QUEUED" || page.status === "COMPUTING") setMode("LIVE_COMPUTING");
        for (const rawEvent of page.events) {
          next = await acceptEvent(next, rawEvent);
          if (generation !== generationRef.current) return;
          if (next.lifecycle === "REJECTED") {
            setRejectedRaw(rawEvent);
            setState(next);
            setMode("DECLINED");
            return;
          }
        }
        const acceptedHead = next.events.at(-1);
        const cursorMatches = acceptedHead
          ? page.cursor?.seq === acceptedHead.seq && page.cursor.head === acceptedHead.event_hash
          : page.cursor === null;
        if (!cursorMatches) {
          next = rejectRun(next, "returned cursor conflicts with the browser-verified head");
          setState(next);
          setMode("DECLINED");
          return;
        }
        setState(next);
        if (page.rejectedRaw !== undefined && page.rejectedRaw !== null) {
          setRejectedRaw(page.rejectedRaw);
          next = rejectRun(next, page.error ?? "worker returned an unrecognized raw event");
          setState(next);
          setMode("DECLINED");
          return;
        }
        if (page.status === "FAILED") throw new Error(page.error ?? "Forge worker failed");
        if (page.status === "SEALED") {
          const [bundle, liveEnvelope] = await Promise.all([
            responseJson<RunBundleV1>(await fetch(`/api/runs/${runId}/bundle`, { cache: "no-store" })),
            responseJson<SealedEvidenceEnvelope>(await fetch(`/api/runs/${runId}/evidence`, { cache: "no-store" })),
          ]);
          if (generation !== generationRef.current) return;
          const verification = await verifyEvidenceSeal(next, bundle, liveEnvelope);
          next = sealRun(next, verification);
          setState(next);
          if (next.lifecycle === "REJECTED") {
            setMode("DECLINED");
            return;
          }
          setEvidence(liveEnvelope.corpus);
          setMirrorSemanticSealEventId(verification.semanticSealEventId);
          setMirrorSemanticSealEventHash(verification.semanticSealEventHash);
          setDownloadHref(`/api/runs/${runId}/bundle?download=1`);
          setMode("LIVE_PLAYBACK");
          return;
        }
        await wait(100);
      }
    } catch (error) {
      if (generation !== generationRef.current) return;
      const message = error instanceof Error ? error.message : "visitor run failed";
      setState((current) => rejectRun(current, message));
      setMode("DECLINED");
      setFeedError(message);
    }
  };

  const startStatelessFeed = async (request: FeedRequestV1, requested: UrlRequest | null = null) => {
    const generation = ++generationRef.current;
    setFeedError(null);
    setRejectedRaw(null);
    setActiveRequest(request);
    resetMirrorSession();
    setDownloadHref(null);
    setMode("LIVE_COMPUTING");
    try {
      const sealed = await responseJson<StatelessRunResponse>(await fetch("/api/forge_runtime", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      }));
      const verified = await verifyStatelessRun(sealed);
      if (generation !== generationRef.current) return;
      const next = requested ? applyUrlRequest(verified.state, requested) : verified.state;
      setState(next);
      setEvidence(verified.evidence);
      setMirrorSemanticSealEventId(verified.semanticSealEventId);
      setMirrorSemanticSealEventHash(verified.semanticSealEventHash);
      setActiveRequest(verified.request);
      setDownloadHref(verified.downloadHref);
      setMode("LIVE_PLAYBACK");
    } catch (error) {
      if (generation !== generationRef.current) return;
      const message = error instanceof Error ? error.message : "visitor feed could not seal";
      setState((current) => rejectRun(current, message));
      setMode("DECLINED");
      setFeedError(message);
    }
  };

  const startFeed = async (request: FeedRequestV1) => {
    if (STATELESS_FORGE) {
      await startStatelessFeed(request);
      return;
    }
    setFeedError(null);
    setRejectedRaw(null);
    setActiveRequest(request);
    resetMirrorSession();
    setDownloadHref(null);
    const browserKey = ensureBrowserSession();
    try {
      const started = await responseJson<{ run_id: string }>(await fetch("/api/runs", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forge-session": browserKey,
        },
        body: JSON.stringify(request),
      }));
      const generation = ++generationRef.current;
      const next = emptyState(started.run_id);
      setState(next);
      setMode("LIVE_COMPUTING");
      setEvidence(withheldEvidence(started.run_id));
      void consumeRun(started.run_id, generation, next);
    } catch (error) {
      setMode("DECLINED");
      setFeedError(error instanceof Error ? error.message : "visitor feed could not start");
    }
  };

  const launchCounterfactual = async (request: CounterfactualRequest): Promise<string> => {
    if (STATELESS_FORGE) {
      const sealed = await responseJson<StatelessRunResponse>(await fetch("/api/forge_runtime", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      }));
      return (await verifyStatelessRun(sealed)).state.runId;
    }
    const browserKey = ensureBrowserSession();
    const response = await fetch("/api/runs", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forge-session": browserKey,
      },
      body: JSON.stringify(request),
    });
    return (await responseJson<{ run_id: string }>(response)).run_id;
  };

  useEffect(() => {
    ensureBrowserSession();
    const requested = parseUrlRequest(new URL(window.location.href));
    const linked = requested.runId;
    if (linked && linked !== REFERENCE_RUN_ID && /^sha256:[0-9a-f]{64}$/.test(linked)) {
      if (STATELESS_FORGE && requested.feedRequest) {
        void startStatelessFeed(requested.feedRequest, requested);
        return () => { generationRef.current += 1; };
      }
      const generation = ++generationRef.current;
      const next = emptyState(linked);
      setState(next);
      setMode("RESTORING");
      setEvidence(withheldEvidence(linked));
      resetMirrorSession();
      void consumeRun(linked, generation, next);
    } else {
      void showReferenceReplay(requested);
    }
    return () => { generationRef.current += 1; };
    // The first client load owns direct-link restoration. Later run changes
    // are handled by the verified stream and history replacement above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state.lifecycle === "SEALED" && (mode === "REPLAY" || mode === "LIVE_PLAYBACK")) {
      writeUrlState(state, activeRequest);
    }
  }, [activeRequest, mode, state]);

  useEffect(() => {
    setMediaBus((current) => {
      if (current.runId !== state.runId) {
        return changeMediaBusRun(current, state.runId, state.bundle?.replay_checksum ?? state.headHash);
      }
      if (state.bundle?.replay_checksum && current.worldChecksum !== state.bundle.replay_checksum) {
        return bindMediaBusChecksum(current, state.bundle.replay_checksum);
      }
      return current;
    });
  }, [state.bundle?.replay_checksum, state.headHash, state.runId]);

  const presentedEvent = state.presentation.cursor > 0
    ? state.events[Math.min(state.presentation.cursor, state.events.length) - 1] ?? null
    : null;
  const presentedMovement = presentedEvent
    ? roomMovementRegistry.movements.find((movement) => movement.allowed_event_types.includes(presentedEvent.event_type)) ?? null
    : null;

  useEffect(() => {
    if (!presentedEvent || !presentedMovement) return;
    const eventPayload = presentedEvent.payload as Record<string, unknown>;
    setMediaBus((current) => scheduleEventAccent(current, {
      runId: state.runId,
      eventId: presentedEvent.event_id,
      eventType: presentedEvent.event_type,
      childId: typeof eventPayload.child_id === "string" ? eventPayload.child_id : null,
      evidenceRef: presentedEvent.evidence_refs[0] ?? presentedEvent.source_ref.path,
      presentationTime: state.presentation.cursor,
      payload: eventPayload,
    }));
  }, [mediaBus.autoplay, mediaBus.muted, presentedEvent, presentedMovement, state.presentation.cursor, state.runId]);

  useEffect(() => {
    if (state.presentation.paused || state.presentation.cursor >= state.events.length
      || (mode !== "REPLAY" && mode !== "LIVE_PLAYBACK")) return;
    const timer = window.setTimeout(() => {
      setState((current) => setPresentationCursor(current, current.presentation.cursor + 1));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [mode, state.events.length, state.presentation.cursor, state.presentation.paused]);

  return (
    <>
      <FieldBook
        state={state}
        browserSession={browserSession}
        evidence={evidence}
        mediaBus={mediaBus}
        mirrorConsent={mirrorConsent}
        mirrorAnswers={mirrorAnswers}
        mirrorSemanticSealEventId={mirrorSemanticSealEventId}
        mirrorPreseal={mirrorPreseal}
        onMirrorAuthorize={() => setMirrorConsent(true)}
        onMirrorAnswer={(answer) => {
          setMirrorAnswers((current) => bindMirrorSessionAnswer(current, answer));
        }}
        roomControls={(
          <div className="instrument-controls">
            <FeedRitual
              disabled={mode === "LIVE_COMPUTING"}
              externalError={feedError}
              onFeed={startFeed}
              onUseReplay={() => void showReferenceReplay()}
            />
            <RunStatus mode={mode} state={state} />
            <ReplayControls state={state} onStateChange={setState} />
            <AudioControls
              bus={mediaBus}
              onMutedChange={(muted) => setMediaBus((current) => muteMediaBus(current, muted))}
              onRequestAudio={() => setMediaBus((current) => allowAutoplay(current))}
            />
          </div>
        )}
        onRoomOpened={(event, presentationTime) => {
          const eventPayload = event.payload as Record<string, unknown>;
          setMediaBus((current) => scheduleEventAccent(current, {
            runId: state.runId,
            eventId: event.event_id,
            eventType: event.event_type,
            childId: typeof eventPayload.child_id === "string" ? eventPayload.child_id : null,
            evidenceRef: event.evidence_refs[0] ?? event.source_ref.path,
            presentationTime,
            payload: eventPayload,
          }));
        }}
        onStateChange={setState}
        onCounterfactual={launchCounterfactual}
        rejectedRaw={rejectedRaw}
      />
      {rejectedRaw ? (
        <details className="rejected-event" open>
          <summary>Raw rejected event</summary>
          <pre>{JSON.stringify(rejectedRaw, null, 2)}</pre>
        </details>
      ) : null}
      {state.lifecycle === "SEALED" && downloadHref
          && (mode === "REPLAY" || mode === "LIVE_PLAYBACK") ? (
        <div className="post-proof">
          <a className="bundle-download" href={downloadHref}>
            Download verified Forge bundle
          </a>
          <ResearchWalkthroughLink state={state} evidence={evidence} />
          <p className="mirror-handoff-progress" role="status">
            Mirror handoff: {Object.keys(mirrorAnswers).length}/7 room observations bound. {mirrorSessionComplete(mirrorAnswers)
              ? "Observation ledger complete; the portable dossier remains withheld until its reflections and separate handoff consent are sealed."
              : "The portable dossier remains withheld until all seven rooms answer."}
          </p>
        </div>
      ) : null}
      {state.lifecycle === "SEALED" && state.bundle && activeRequest && mirrorSemanticSealEventHash
        && mirrorConsent && mirrorSessionComplete(mirrorAnswers) ? (
        <MirrorGiftForge
          key={`${state.runId}:${mirrorSemanticSealEventHash}`}
          runId={state.runId}
          eventChainHead={mirrorSemanticSealEventHash}
          request={activeRequest}
          answers={mirrorAnswers}
          captureAuthorized={mirrorConsent}
          onPresealReady={setMirrorPreseal}
        />
      ) : null}
    </>
  );
}
