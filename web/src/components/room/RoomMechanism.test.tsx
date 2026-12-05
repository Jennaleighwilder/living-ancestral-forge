import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { pythonProducedEvents } from "../../lib/schemas/fixtures";
import type { DomainEventV1 } from "../../lib/schemas/forge";
import { RoomMechanism } from "./RoomMechanism";

function eventOfType(eventType: string): DomainEventV1 {
  const event = pythonProducedEvents.find((candidate) => candidate.event_type === eventType);
  if (!event) throw new TypeError(`fixture does not contain ${eventType}`);
  return event as unknown as DomainEventV1;
}

const MECHANISMS = [
  [1, "run.opened", "seed-latch", "Commission"],
  [2, "children.ranked", "twin-sorter", "Twin Nursery"],
  [3, "public.case_passed", "threshold-corridor", "Public Corridor"],
  [4, "hidden.access_consumed", "spent-key", "One-use Hidden Gate"],
  [5, "rollback.restored", "restore-balance", "Restoration Chamber"],
  [6, "lineage.edge_created", "lineage-press", "Admission Archive"],
  [7, "manifest.sealed", "gift-forge", "Portable Gift Forge"],
] as const;

describe("seven verified room mechanisms", () => {
  it.each(MECHANISMS)(
    "gives Room %s a distinct event-bound mechanism",
    (shell, eventType, mechanism, name) => {
      const event = eventOfType(eventType);
      render(<RoomMechanism shell={shell} event={event} />);
      const room = screen.getByRole("region", { name: `${name} verified mechanism` });
      expect(room).toHaveAttribute("data-room", String(shell));
      expect(room).toHaveAttribute("data-mechanism", mechanism);
      expect(room).toHaveAttribute("data-event-id", event.event_id);
      expect(within(room).getByText(event.event_type)).toBeVisible();
    },
  );

  it("renders the exact five-child order admitted by the Room II ranking event", () => {
    const event = eventOfType("children.ranked");
    const childIds = event.payload.child_ids as string[];
    render(<RoomMechanism shell={2} event={event} />);

    const order = screen.getByRole("list", { name: "Verified candidate order" });
    expect(within(order).getAllByRole("listitem")).toHaveLength(5);
    expect(within(order).getAllByRole("listitem").map((item) => item.textContent)).toEqual(
      childIds.map((childId, index) => `${index + 1}${childId}`),
    );
    expect(screen.getByText("fixed order · seed 33")).toBeVisible();
  });

  it("shows that Room IV consumes exactly one access and Room V restores an exact hash", () => {
    const access = eventOfType("hidden.access_consumed");
    const restoration = eventOfType("rollback.restored");
    const { rerender } = render(<RoomMechanism shell={4} event={access} />);
    expect(screen.getByText("0 → 1 access")).toBeVisible();

    rerender(<RoomMechanism shell={5} event={restoration} />);
    const hash = String(restoration.payload.before_sha256);
    expect(screen.getAllByText(hash)).toHaveLength(2);
    expect(screen.getByText("EXACT RESTORE")).toBeVisible();
  });
});
