import {
  setPresentationCursor,
  setPresentationPaused,
  type VerifiedRunState,
} from "../../lib/run-store/reducer";

export function ReplayControls({ state, onStateChange }: Readonly<{
  state: VerifiedRunState;
  onStateChange: (state: VerifiedRunState) => void;
}>) {
  const max = Math.max(state.events.length, 1);
  const shownCursor = Math.min(state.presentation.cursor, state.events.length);
  return (
    <section className="replay-controls" role="group" aria-label="Verified trace playback">
      <button
        type="button"
        onClick={() => onStateChange(setPresentationPaused(state, !state.presentation.paused))}
      >
        {state.presentation.paused ? "Resume presentation" : "Pause presentation"}
      </button>
      <label>
        <span>Verified trace position</span>
        <input
          type="range"
          min="0"
          max={max}
          value={shownCursor}
          aria-label="Presentation scrubber"
          onChange={(event) => onStateChange(setPresentationCursor(state, Number(event.target.value)))}
        />
      </label>
      <output>{shownCursor} / {state.events.length} events</output>
      <small>Presentation only · sealed evidence never changes</small>
    </section>
  );
}
