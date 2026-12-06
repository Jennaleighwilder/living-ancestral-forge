import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMediaBus, scheduleEventAccent } from "../../lib/audio/media-bus";
import { roomMovementRegistry } from "../../lib/audio/room-movement-registry";
import { AudioControls } from "./AudioControls";

afterEach(cleanup);
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});

describe("authored score playback control", () => {
  it("renders the event-selected approved room master as presentation-only audio", () => {
    const movement = {
      ...roomMovementRegistry.movements[0],
      asset_status: "APPROVED_MASTER" as const,
      master_asset: {
        asset_id: "commission-master",
        path: "web/public/media/audio/commission-master.flac",
        sha256: "a".repeat(64),
      },
    };
    const bus = { ...createMediaBus({ runId: "run-a", worldChecksum: "b".repeat(64), autoplayAllowed: true }), movement };
    render(<AudioControls bus={bus} onMutedChange={vi.fn()} onRequestAudio={vi.fn()} />);
    const audio = screen.getByLabelText("Authored score: Commission");
    expect(audio).toHaveAttribute("src", "/media/audio/commission-master.flac");
    expect(audio).toHaveAttribute("preload", "none");
    expect(audio).toHaveAttribute("data-asset-sha256", "a".repeat(64));
    expect(screen.getByRole("status")).toHaveTextContent("Authored room master enabled");
  });

  it("does not claim audible playback when an approved master is absent", () => {
    const bus = createMediaBus({ runId: "run-a", worldChecksum: "b".repeat(64), autoplayAllowed: true });
    render(<AudioControls bus={bus} onMutedChange={vi.fn()} onRequestAudio={vi.fn()} />);
    expect(screen.queryByLabelText(/Authored score:/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("approved room master is not installed");
  });

  it("plays the registered approved one-shot for the latest verified event accent", () => {
    const movement = {
      ...roomMovementRegistry.movements[0],
      asset_status: "APPROVED_MASTER" as const,
      one_shot_assets: [{
        asset_id: "cabinet-wake-click",
        path: "web/public/media/audio/cabinet-wake-click.flac",
        sha256: "c".repeat(64),
      }],
    };
    const scheduled = scheduleEventAccent(
      createMediaBus({ runId: "run-a", worldChecksum: "b".repeat(64), autoplayAllowed: true }),
      {
        runId: "run-a",
        eventId: `sha256:${"d".repeat(64)}`,
        eventType: "run.opened",
        childId: null,
        evidenceRef: "run:opened",
        presentationTime: 1,
        payload: {},
      },
    );
    render(<AudioControls bus={{ ...scheduled, movement }} onMutedChange={vi.fn()} onRequestAudio={vi.fn()} />);
    expect(screen.getByLabelText("Authored event accent: cabinet-wake-click"))
      .toHaveAttribute("src", "/media/audio/cabinet-wake-click.flac");
    expect(screen.getByLabelText("Authored event accent: cabinet-wake-click"))
      .toHaveAttribute("data-asset-sha256", "c".repeat(64));
    expect(screen.getByRole("status")).toHaveTextContent("Authored event accent enabled");
  });
});
