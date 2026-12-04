import type { DomainEventV1 } from "../schemas/forge";
import { anatomyForFamily, isMutationFamily } from "./creature-registry";
import type {
  CreatureProjection,
  ThreadConnection,
  WorldProjection,
} from "./world-state";

type Payload = Record<string, unknown>;

function payload(event: DomainEventV1): Payload {
  return event.payload as Payload;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function strings(value: unknown): readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : [];
}

function candidate(
  event: DomainEventV1,
  taskId: string,
  childId: string,
  family: string,
): CreatureProjection {
  if (!isMutationFamily(family)) throw new TypeError(`unknown mutation family ${family}`);
  return {
    childId,
    taskId,
    mutationFamily: family,
    anatomy: anatomyForFamily(family),
    status: "CANDIDATE",
    statusShape: "open-pearl-ring",
    texture: "pearl-translucent",
    alive: true,
    scarPermanent: false,
    scarMechanism: null,
    goldFilament: false,
    lineageConnected: false,
    admission: "NONE",
    archived: false,
    lastEventId: event.event_id,
  };
}

function scar(
  creature: CreatureProjection,
  mechanism: CreatureProjection["scarMechanism"],
  eventId: string,
): CreatureProjection {
  if (creature.scarPermanent) return creature;
  return {
    ...creature,
    status: "SCAR",
    statusShape: "charcoal-notch",
    texture: "charcoal-violet",
    scarPermanent: true,
    scarMechanism: mechanism,
    goldFilament: false,
    lineageConnected: false,
    archived: true,
    lastEventId: eventId,
  };
}

function updateCreature(
  world: WorldProjection,
  childId: string | null,
  update: (creature: CreatureProjection) => CreatureProjection,
): WorldProjection["creatures"] {
  if (!childId || !world.creatures[childId]) return world.creatures;
  return { ...world.creatures, [childId]: update(world.creatures[childId]) };
}

function accessibleSentence(event: DomainEventV1): string {
  const childId = text(payload(event).child_id);
  const subject = childId ? `Candidate ${childId}` : "The Forge";
  switch (event.event_type) {
    case "run.opened": return "The verified run woke the cabinet.";
    case "child.bred": return `${subject} entered the nursery with a stable family marking.`;
    case "children.ranked": return "The verified candidates took their recorded procession order.";
    case "rollback.snapshot_captured": return "Custodian beetles inventoried the room before the trial.";
    case "public.case_started": return `${subject} entered the public threshold chamber.`;
    case "public.case_passed": return `${subject} passed the visible public case.`;
    case "public.case_failed": return `${subject} received a permanent SCAR from the visible failure.`;
    case "public.suite.passed": return `The warden presented ${subject.toLowerCase()}'s one-use hidden key.`;
    case "public.suite.failed": return `${subject} entered the SCAR archive without a hidden key.`;
    case "hidden.access_consumed": return `${subject}'s hidden key was consumed once.`;
    case "hidden.suite.passed": return `${subject} passed the one-use hidden suite.`;
    case "hidden.suite.failed": return `${subject} received a permanent SCAR from hidden verification.`;
    case "rollback.restored": return "Custodian beetles returned the room to its captured tree hash.";
    case "admission.prepared": return "The scribe moth carried an unsealed prepared receipt to the archive.";
    case "admission.committed": return "The scribe moth moved the committed receipt into the sealed ledger.";
    case "admission.aborted": return "The scribe moth moved the failed receipt to the blackened ledge.";
    case "lineage.edge_created": return `The threadkeeper connected ${subject.toLowerCase()} to verified ancestry.`;
    case "prior.verified_updated": return "The threadkeeper exposed inherited verified memory in the nursery.";
    case "manifest.sealed": return "The final manifest sealed the cabinet.";
    default: return `The verified event ${event.event_type} changed the evidence world.`;
  }
}

export function projectVerifiedEvent(world: WorldProjection, event: DomainEventV1): WorldProjection {
  if (event.run_id !== world.runId) throw new TypeError("world projection cannot cross run IDs");
  if (event.seq < world.eventCount) return world;
  if (event.seq !== world.eventCount) throw new TypeError(`world projection expected event ${world.eventCount}, received ${event.seq}`);

  const body = payload(event);
  const childId = text(body.child_id);
  let next: WorldProjection = {
    ...world,
    eventCount: world.eventCount + 1,
    headHash: event.event_hash,
    lastAccessibleSentence: accessibleSentence(event),
  };

  switch (event.event_type) {
    case "run.opened":
      return { ...next, cabinet: "AWAKE" };

    case "child.bred": {
      const taskId = text(body.task_id);
      const family = text(body.mutation_family);
      if (!childId || !taskId || !family) return next;
      return {
        ...next,
        creatures: {
          ...world.creatures,
          [childId]: world.creatures[childId] ?? candidate(event, taskId, childId, family),
        },
      };
    }

    case "children.ranked":
      return { ...next, ranking: strings(body.child_ids) };

    case "rollback.snapshot_captured":
      return {
        ...next,
        beetles: {
          phase: "INVENTORY",
          trialId: text(body.trial_id),
          childId,
          beforeHash: text(body.before_sha256),
          afterHash: null,
          completionVerified: false,
        },
      };

    case "public.case_failed":
    case "public.suite.failed":
      return { ...next, creatures: updateCreature(world, childId, (entry) => scar(entry, "PUBLIC", event.event_id)) };

    case "public.suite.passed":
      if (!childId || !text(body.trial_id)) return next;
      {
        const trialId = text(body.trial_id)!;
        return {
          ...next,
          warden: {
            keys: {
              ...world.warden.keys,
              [trialId]: world.warden.keys[trialId]?.consumed
                ? world.warden.keys[trialId]
                : { trialId, childId, available: true, consumed: false, accessCount: 0 },
            },
          },
        };
      }

    case "hidden.access_consumed": {
      const trialId = text(body.trial_id);
      if (!childId || !trialId) return next;
      const accessCount = typeof body.access_count === "number" ? body.access_count : 1;
      const previous = world.warden.keys[trialId];
      if (previous?.consumed) return next;
      return {
        ...next,
        warden: {
          keys: {
            ...world.warden.keys,
            [trialId]: { trialId, childId, available: false, consumed: true, accessCount },
          },
        },
      };
    }

    case "hidden.suite.failed":
      return { ...next, creatures: updateCreature(world, childId, (entry) => scar(entry, "HIDDEN", event.event_id)) };

    case "rollback.restored": {
      const beforeHash = text(body.before_sha256);
      const afterHash = text(body.after_sha256);
      const verified = body.restored === true && beforeHash !== null && beforeHash === afterHash;
      return {
        ...next,
        beetles: {
          phase: verified ? "RESTORED" : "MISMATCH",
          trialId: text(body.trial_id),
          childId,
          beforeHash,
          afterHash,
          completionVerified: verified,
        },
      };
    }

    case "admission.prepared":
      return {
        ...next,
        creatures: updateCreature(world, childId, (entry) => ({ ...entry, admission: "PREPARED", lastEventId: event.event_id })),
        scribeMoth: {
          lifecycle: "PREPARED",
          position: "archive-threshold",
          childId,
          receiptHash: text(body.prepared_receipt_hash),
        },
      };

    case "admission.committed": {
      const outcome = text(body.outcome_status);
      const creatures = updateCreature(world, childId, (entry) => {
        if (outcome === "SCAR") {
          return { ...scar(entry, "ADMISSION", event.event_id), admission: "COMMITTED_SCAR" };
        }
        if (outcome === "GOLD" && !entry.scarPermanent) {
          return { ...entry, admission: "COMMITTED_GOLD", lastEventId: event.event_id };
        }
        return entry;
      });
      return {
        ...next,
        creatures,
        scribeMoth: {
          lifecycle: "COMMITTED",
          position: "sealed-ledger",
          childId,
          receiptHash: text(body.receipt_hash),
        },
      };
    }

    case "admission.aborted":
      return {
        ...next,
        creatures: updateCreature(world, childId, (entry) => ({ ...entry, admission: "ABORTED", lastEventId: event.event_id })),
        scribeMoth: {
          lifecycle: "ABORTED",
          position: "blackened-ledge",
          childId,
          receiptHash: text(body.aborted_receipt_hash),
        },
      };

    case "lineage.edge_created": {
      if (!childId) return next;
      const creature = world.creatures[childId];
      if (!creature || creature.admission !== "COMMITTED_GOLD" || creature.scarPermanent) return next;
      const connection: ThreadConnection = {
        childId,
        parentIds: strings(body.parent_ids),
        edgeHash: text(body.edge_hash) ?? "",
        eventId: event.event_id,
      };
      return {
        ...next,
        creatures: {
          ...world.creatures,
          [childId]: {
            ...creature,
            status: "GOLD",
            statusShape: "gold-thread-eye",
            texture: "fine-gold-filament",
            goldFilament: true,
            lineageConnected: true,
            archived: false,
            lastEventId: event.event_id,
          },
        },
        threadkeeper: {
          ...world.threadkeeper,
          connections: [...world.threadkeeper.connections, connection],
        },
      };
    }

    case "prior.verified_updated": {
      const family = text(body.mutation_family);
      if (!family || !isMutationFamily(family) || world.threadkeeper.inheritedFamilies.includes(family)) return next;
      return {
        ...next,
        threadkeeper: {
          ...world.threadkeeper,
          inheritedFamilies: [...world.threadkeeper.inheritedFamilies, family],
        },
      };
    }

    case "manifest.sealed":
      return { ...next, cabinet: "SEALED", manifestSealed: true };

    default:
      return next;
  }
}
