import type { FieldBookTab, VerifiedRunState } from "../../lib/run-store/reducer";

export function SpecimenProjection({ state, onNavigate }: Readonly<{
  state: VerifiedRunState;
  onNavigate?: (tab: FieldBookTab) => void;
}>) {
  return (
    <div className="instrument-projection specimen-projection">
      <p className="eyebrow">PORTABLE GIFT</p>
      <h2>Specimen</h2>
      {state.lifecycle === "SEALED" && state.bundle ? (
        <dl>
          <div><dt>Run</dt><dd><code>{state.bundle.run_id}</code></dd></div>
          <div><dt>Event chain</dt><dd><code>{state.bundle.event_chain_head}</code></dd></div>
          <div><dt>Replay checksum</dt><dd><code>{state.bundle.replay_checksum}</code></dd></div>
          <div><dt>Inventoried files</dt><dd>{state.bundle.files.length}</dd></div>
        </dl>
      ) : (
        <p>WITHHELD — the gift cannot fold until the run bundle seals.</p>
      )}
      {onNavigate ? <button type="button" onClick={() => onNavigate("Room")}>Return to room</button> : null}
    </div>
  );
}
