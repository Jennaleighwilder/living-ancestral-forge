import type { DomainEventV1 } from "../schemas/forge";
import type { VerifiedRunState } from "./reducer";

const SHELL_BY_EVENT_PREFIX: readonly [string, number][] = [
  ["run.", 1],
  ["task.", 1],
  ["parents.", 2],
  ["child.", 2],
  ["children.", 2],
  ["public.", 3],
  ["hidden.", 4],
  ["rollback.", 5],
  ["admission.", 6],
  ["lineage.", 6],
  ["prior.", 6],
  ["manifest.", 7],
];

function payload(event: DomainEventV1): Record<string, unknown> {
  return event.payload as Record<string, unknown>;
}

export function selectSelectedEvent(state: VerifiedRunState): DomainEventV1 | null {
  if (!state.selection.eventId) {
    return state.events.at(-1) ?? null;
  }
  return state.events.find((event) => event.event_id === state.selection.eventId)
    ?? state.events.at(-1)
    ?? null;
}

export function selectSelectedShell(state: VerifiedRunState): number | null {
  if (state.selection.shell !== null) {
    return state.selection.shell;
  }
  const event = selectSelectedEvent(state);
  if (!event) {
    return null;
  }
  return SHELL_BY_EVENT_PREFIX.find(([prefix]) => event.event_type.startsWith(prefix))?.[1] ?? null;
}

export function selectSelectedCreature(state: VerifiedRunState): string | null {
  return state.selection.creatureId;
}

export function selectSelectedClaim(state: VerifiedRunState): string | null {
  return state.selection.claimId;
}

export type PresentationState = "WITHHELD" | "PROVISIONAL" | "SEALED" | "REJECTED";

export function selectPresentationState(state: VerifiedRunState): PresentationState {
  if (state.lifecycle === "REJECTED") return "REJECTED";
  if (state.lifecycle === "SEALED") return "SEALED";
  if (state.events.length) return "PROVISIONAL";
  return "WITHHELD";
}

export function selectShellObligations(state: VerifiedRunState): readonly boolean[] {
  const has = (kind: string) => state.events.some((event) => event.event_type === kind);
  const rankedStrategies = new Set(
    state.events
      .filter((event) => event.event_type === "children.ranked")
      .map((event) => payload(event).strategy)
      .filter((strategy): strategy is string => typeof strategy === "string"),
  );
  const restored = state.events.some((event) => {
    if (event.event_type !== "rollback.restored") return false;
    const evidence = payload(event);
    return evidence.restored === true && evidence.before_sha256 === evidence.after_sha256;
  });
  return [
    has("run.opened"),
    ["fixed", "random", "lineage"].every((strategy) => rankedStrategies.has(strategy)),
    has("public.suite.passed") || has("public.suite.failed"),
    has("hidden.access_consumed"),
    restored,
    has("admission.committed") || has("admission.aborted"),
    state.lifecycle === "SEALED" && has("manifest.sealed"),
  ];
}

export type CandidatePresentation = {
  readonly status: "CANDIDATE" | "SCAR" | "GOLD";
  readonly authoritative: boolean;
};

export function selectCandidatePresentation(
  state: VerifiedRunState,
  childId: string,
): CandidatePresentation {
  let committed: DomainEventV1 | undefined;
  for (let index = state.events.length - 1; index >= 0; index -= 1) {
    const event = state.events[index];
    if (event.event_type === "admission.committed" && payload(event).child_id === childId) {
      committed = event;
      break;
    }
  }
  if (!committed) {
    return { status: "CANDIDATE", authoritative: false };
  }
  const outcome = payload(committed).outcome_status;
  if (outcome === "SCAR") {
    return { status: "SCAR", authoritative: state.lifecycle === "SEALED" };
  }
  const hasLineageEdge = state.events.some((event) =>
    event.event_type === "lineage.edge_created" && payload(event).child_id === childId,
  );
  if (outcome === "GOLD" && hasLineageEdge && state.lifecycle === "SEALED") {
    return { status: "GOLD", authoritative: true };
  }
  return { status: "CANDIDATE", authoritative: false };
}
