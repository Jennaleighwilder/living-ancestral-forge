"use client";

import { useMemo } from "react";

import type { DomainEventV1 } from "../../lib/schemas/forge";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import {
  selectCandidatePresentation,
  selectShellObligations,
} from "../../lib/run-store/selectors";
import { projectVerifiedEvent } from "../../lib/world/project-event";
import { createWorldProjection } from "../../lib/world/world-state";
import { WorldStage } from "../world/WorldStage";

const SHELLS = [
  { numeral: "I", name: "Commission", verb: "declare", question: "Can the request be frozen and named?" },
  { numeral: "II", name: "Twin Nursery", verb: "match", question: "Did every arm inherit the same starting material?" },
  { numeral: "III", name: "Public Corridor", verb: "test", question: "What happened at each visible threshold?" },
  { numeral: "IV", name: "One-use Hidden Gate", verb: "generalize", question: "Was the held-out key consumed exactly once?" },
  { numeral: "V", name: "Restoration Chamber", verb: "restore", question: "Did the room return to its captured state?" },
  { numeral: "VI", name: "Admission Archive", verb: "admit", question: "Which outcome did storage actually commit?" },
  { numeral: "VII", name: "Portable Gift Forge", verb: "transfer", question: "Can another mind verify the sealed specimen?" },
] as const;

function payload(event: DomainEventV1): Record<string, unknown> {
  return event.payload as Record<string, unknown>;
}

export function RoomProjection({ state, onInspectEvent, onInspectShell }: Readonly<{
  state: VerifiedRunState;
  onInspectEvent?: (eventId: string, childId: string) => void;
  onInspectShell?: (shell: number) => void;
}>) {
  const obligations = selectShellObligations(state);
  const world = useMemo(
    () => state.events.reduce(projectVerifiedEvent, createWorldProjection({
      runId: state.runId,
      replayChecksum: state.bundle?.replay_checksum ?? null,
    })),
    [state.bundle?.replay_checksum, state.events, state.runId],
  );
  const children = Array.from(new Set(
    state.events
      .map((event) => payload(event).child_id)
      .filter((child): child is string => typeof child === "string"),
  ));
  const terminalChildren = children
    .map((childId) => ({ childId, presentation: selectCandidatePresentation(state, childId) }))
    .filter(({ presentation }) => presentation.status !== "CANDIDATE");

  return (
    <div className="room-projection">
      <header className="room-heading">
        <p className="eyebrow">A CABINET THAT OPENS ONLY FROM EVIDENCE</p>
        <h2>Seven nested proof obligations</h2>
        <p>Each shell opens from a verified Forge transition. No timer, scroll position, film, or color can advance it.</p>
      </header>
      <WorldStage
        world={world}
        selectedCreatureId={state.selection.creatureId}
        onSelectCreature={onInspectEvent ? (childId) => {
          const creature = world.creatures[childId];
          if (creature) onInspectEvent(creature.lastEventId, childId);
        } : undefined}
      />
      <div className="shell-grid" aria-label="Seven proof shells">
        {SHELLS.map((shell, index) => (
          <article
            key={shell.name}
            aria-label={`Proof shell ${shell.numeral}: ${shell.name}`}
            data-research-verb={shell.verb}
            data-open={obligations[index]}
            className="proof-shell"
          >
            <span className="shell-numeral">{shell.numeral}</span>
            <div>
              <p className="shell-verb">{shell.verb}</p>
              <h3>{shell.name}</h3>
              <p>{shell.question}</p>
            </div>
            <strong className="shell-state">{obligations[index] ? "OPEN" : "WITHHELD"}</strong>
            {obligations[index] && onInspectShell ? (
              <button type="button" onClick={() => onInspectShell(index + 1)}>
                Open {shell.name} bench
              </button>
            ) : null}
          </article>
        ))}
      </div>
      {terminalChildren.length ? (
        <section className="candidate-ledger" aria-label="Candidate outcome marks">
          <h3>Marks the room must remember</h3>
          <div>
            {terminalChildren.map(({ childId, presentation }) => (
              <article key={childId} className={`candidate-mark ${presentation.status.toLowerCase()}`}>
                <span
                  className="status-shape"
                  data-testid={presentation.status === "GOLD" ? "gold-thread" : "scar-notch"}
                  aria-hidden="true"
                >
                  {presentation.status === "GOLD" ? "◎" : "⌁"}
                </span>
                <strong>{presentation.status}</strong>
                <code>{childId}</code>
                <span>{presentation.authoritative ? "authoritative" : "provisional"}</span>
                {onInspectEvent ? (
                  <button
                    type="button"
                    onClick={() => {
                      const admission = [...state.events].reverse().find((event) =>
                        event.event_type === "admission.committed" && payload(event).child_id === childId,
                      );
                      if (admission) onInspectEvent(admission.event_id, childId);
                    }}
                  >
                    Inspect evidence for {childId}
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
