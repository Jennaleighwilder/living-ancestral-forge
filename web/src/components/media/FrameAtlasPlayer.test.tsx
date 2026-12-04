import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { initialMediaCueRegistry } from "../../lib/media/cue-registry";
import { FrameAtlasPlayer } from "./FrameAtlasPlayer";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("authored atlas load custody", () => {
  it("cannot report cue completion before the atlas pixels load", async () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    const cue = initialMediaCueRegistry.byCueId["public-case-pass"];
    const { container } = render(
      <FrameAtlasPlayer
        cue={cue}
        availability="READY"
        atlas={{
          src: "/media/cue/atlas.webp",
          posterSrc: "/media/cue/poster.webp",
          reducedStillSrcs: ["/media/cue/a.webp", "/media/cue/b.webp", "/media/cue/c.webp"],
          columns: 6,
          rows: 6,
          width: 16,
          height: 16,
          accessibleEventText: "Verified public result.",
          proofLayerSrcs: [],
        }}
        onComplete={onComplete}
      />,
    );
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(onComplete).not.toHaveBeenCalled();
    fireEvent.load(container.querySelector("img[hidden]")!);
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
