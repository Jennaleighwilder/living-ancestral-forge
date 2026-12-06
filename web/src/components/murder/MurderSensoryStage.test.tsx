import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { MurderCuePlan } from "../../lib/murder/cue-resolver";
import { MurderSensoryStage } from "./MurderSensoryStage";

const plan: MurderCuePlan = {
  schema: "murder.cue-plan/v1",
  session_id: `sha256:${"1".repeat(64)}`,
  run_id: `sha256:${"2".repeat(64)}`,
  authority_receipt_id: `sha256:${"3".repeat(64)}`,
  event_id: `sha256:${"4".repeat(64)}`,
  event_type: "children.ranked",
  room: 2,
  cue_state: "ADMITTED",
  cue_id: "twin-inspection",
  audio_assets: [{
    asset_id: "before-the-rhythm-master",
    kind: "master",
    path: "web/public/media/audio/room-02/before-the-rhythm-master.mp3",
    sha256: "5".repeat(64),
  }],
  video_assets: [{
    asset_id: "twin-inspection-hero-film",
    kind: "film",
    path: "web/public/media/twin-inspection/hero-twin-inspection-v1.mp4",
    sha256: "6".repeat(64),
    poster_path: "web/public/media/twin-inspection/hero-twin-inspection-poster-v1.webp",
    poster_sha256: "7".repeat(64),
  }],
  asset_manifest_sha256: "8".repeat(64),
  availability: "READY",
  missing_render: null,
  presentation_only: true,
  evidence_authority: false,
  unlock_authority: false,
};

describe("receipt-bound Murder sensory stage", () => {
  it("reports the first actual media playback exactly once without claiming authority", () => {
    const onRendered = vi.fn();
    render(
      <MurderSensoryStage
        plan={plan}
        receipt={null}
        error={null}
        onRendered={onRendered}
      />,
    );
    const stage = screen.getByRole("region", { name: "Receipt-bound sensory state twin-inspection" });
    expect(stage).toHaveAttribute("data-presentation-only", "true");
    expect(stage).toHaveAttribute("data-evidence-authority", "false");
    expect(stage).toHaveAttribute("data-unlock-authority", "false");
    const film = screen.getByLabelText("Receipt-bound film: twin-inspection-hero-film");
    expect(film).toHaveAttribute("src", "/media/twin-inspection/hero-twin-inspection-v1.mp4");
    expect(film).toHaveAttribute("data-asset-sha256", "6".repeat(64));
    fireEvent.playing(film);
    fireEvent.playing(screen.getByLabelText("Receipt-bound audio: before-the-rhythm-master"));
    expect(onRendered).toHaveBeenCalledTimes(1);
  });
});
