import type { VerifiedRunState } from "../../lib/run-store/reducer";

export type InstrumentMode = "REPLAY" | "RESTORING" | "LIVE_COMPUTING" | "LIVE_PLAYBACK" | "DECLINED";

export function RunStatus({ mode, state }: Readonly<{ mode: InstrumentMode; state: VerifiedRunState }>) {
  const label = state.lifecycle === "REJECTED" ? "REJECTED"
    : mode === "RESTORING" ? "RESTORING VERIFIED RUN"
      : mode === "LIVE_COMPUTING" ? "LIVE EXECUTION"
      : mode === "LIVE_PLAYBACK" ? "COMPUTED LIVE · PLAYING VERIFIED TRACE"
        : mode === "DECLINED" ? "VISITOR FEED DECLINED · REPLAY AVAILABLE"
          : "VERIFIED SEED-33 REPLAY";
  return (
    <div className={`execution-mode mode-${mode.toLowerCase()}`} role="status" aria-label="Execution mode" aria-live="polite">
      <strong>{label}</strong>
      <code data-testid="active-run-id">{state.runId}</code>
    </div>
  );
}
