import type { DomainEventV1 } from "../schemas/forge";

const EVENT_ROOM: Readonly<Record<DomainEventV1["event_type"], number>> = {
  "run.opened": 1,
  "task.declared": 1,
  "parents.loaded": 2,
  "child.bred": 2,
  "children.ranked": 2,
  "rollback.snapshot_captured": 3,
  "public.case_started": 3,
  "public.case_passed": 3,
  "public.case_failed": 3,
  "public.suite.passed": 3,
  "public.suite.failed": 3,
  "hidden.access_consumed": 4,
  "hidden.suite.passed": 4,
  "hidden.suite.failed": 4,
  "rollback.restored": 5,
  "admission.prepared": 6,
  "admission.committed": 6,
  "admission.aborted": 6,
  "lineage.edge_created": 6,
  "prior.verified_updated": 6,
  "manifest.sealed": 7,
};

export function murderRoomForEvent(event: DomainEventV1): number {
  return EVENT_ROOM[event.event_type];
}

export function expectedRoomEventIds(
  events: readonly DomainEventV1[],
  room: number,
): string[] {
  return events
    .filter((event) => murderRoomForEvent(event) === room)
    .map((event) => event.event_id);
}

export function eventIdsByMurderRoom(
  events: readonly DomainEventV1[],
): Readonly<Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, readonly string[]>>> {
  return Object.fromEntries(Array.from({ length: 7 }, (_, index) => {
    const room = (index + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
    return [room, expectedRoomEventIds(events, room)];
  }));
}
