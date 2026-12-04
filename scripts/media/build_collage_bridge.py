#!/usr/bin/env python3
"""Build an authored torn-paper replacement bridge between two stills."""

from __future__ import annotations

import argparse
import base64
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path


GOLD = "#f6d47a"


def _run(command: list[str]) -> None:
    subprocess.run(command, check=True)


def _data_uri(path: Path) -> str:
    media_types = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
    }
    media_type = media_types.get(path.suffix.lower())
    if media_type is None:
        raise ValueError(f"unsupported collage endpoint format: {path.suffix}")
    payload = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{media_type};base64,{payload}"


def _points(width: int, height: int) -> list[list[tuple[float, float]]]:
    """Return a shared irregular 3x3 mesh that tiles the full frame."""

    x1 = width * 0.30
    x2 = width * 0.69
    y1 = height * 0.31
    y2 = height * 0.68
    return [
        [(0, 0), (x1, 0), (x2, 0), (width, 0)],
        [
            (0, y1 + height * 0.02),
            (x1 - width * 0.02, y1 - height * 0.02),
            (x2 + width * 0.02, y1 + height * 0.03),
            (width, y1),
        ],
        [
            (0, y2),
            (x1 + width * 0.03, y2 + height * 0.03),
            (x2 - width * 0.03, y2 - height * 0.02),
            (width, y2 + height * 0.02),
        ],
        [(0, height), (x1, height), (x2, height), (width, height)],
    ]


def _polygons(width: int, height: int) -> list[list[tuple[float, float]]]:
    mesh = _points(width, height)
    return [
        [mesh[row][column], mesh[row][column + 1], mesh[row + 1][column + 1], mesh[row + 1][column]]
        for row in range(3)
        for column in range(3)
    ]


def _polygon_text(points: list[tuple[float, float]]) -> str:
    return " ".join(f"{x:.2f},{y:.2f}" for x, y in points)


def _svg_frame(
    old_uri: str,
    new_uri: str,
    width: int,
    height: int,
    progress_by_panel: list[float],
) -> str:
    polygons = _polygons(width, height)
    order = [4, 1, 3, 5, 7, 0, 2, 6, 8]
    fragments: list[str] = []

    for rank, panel in enumerate(order):
        progress = progress_by_panel[rank]
        if progress <= 0:
            continue
        points = polygons[panel]
        cx = sum(point[0] for point in points) / len(points)
        cy = sum(point[1] for point in points) / len(points)
        direction = -1 if rank % 2 else 1
        dx = direction * width * 0.035 * (1 - progress)
        dy = ((rank % 3) - 1) * height * 0.035 * (1 - progress)
        angle = direction * (4.0 + rank * 0.18) * (1 - progress)
        seam_opacity = max(0.0, 0.88 * (1 - progress))
        polygon = _polygon_text(points)
        fragments.append(
            f"""
  <g transform="translate({dx:.3f} {dy:.3f}) rotate({angle:.3f} {cx:.3f} {cy:.3f})">
    <polygon points="{polygon}" fill="url(#new-image)" stroke="{GOLD}" stroke-width="3" stroke-linejoin="round" stroke-opacity="{seam_opacity:.3f}"/>
  </g>"""
        )

    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">
  <defs>
    <pattern id="new-image" patternUnits="userSpaceOnUse" width="{width}" height="{height}">
      <image href="{new_uri}" x="0" y="0" width="{width}" height="{height}" preserveAspectRatio="xMidYMid slice"/>
    </pattern>
  </defs>
  <image href="{old_uri}" x="0" y="0" width="{width}" height="{height}" preserveAspectRatio="xMidYMid slice"/>
{''.join(fragments)}
</svg>
"""


def _render_source(source: Path, destination: Path, width: int, height: int) -> None:
    if source.suffix.lower() == ".svg":
        _run(
            [
                "rsvg-convert",
                "--width",
                str(width),
                "--height",
                str(height),
                "--output",
                str(destination),
                str(source),
            ]
        )
        return
    _run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(source),
            "-frames:v",
            "1",
            "-vf",
            f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}",
            str(destination),
        ]
    )


def build_frames(
    old: Path,
    new: Path,
    frames_dir: Path,
    width: int,
    height: int,
    fps: int,
    duration: float,
) -> int:
    frame_count = round(fps * duration)
    if frame_count < 8:
        raise ValueError("the collage bridge needs at least eight authored frames")

    old_uri = _data_uri(old)
    new_uri = _data_uri(new)
    if frames_dir.exists():
        if not frames_dir.is_dir() or frames_dir.is_symlink():
            raise ValueError("frames directory must be a real directory")
        unmanaged = sorted(
            path.name
            for path in frames_dir.iterdir()
            if not path.is_file() or re.fullmatch(r"frame-\d{4}\.png", path.name) is None
        )
        if unmanaged:
            raise ValueError(
                "frames directory contains unmanaged entries: " + ", ".join(unmanaged)
            )
    hold = max(2, round(frame_count * 0.17))
    transition_count = frame_count - (2 * hold)
    settle_frames = max(2, round(fps * 0.14))
    panel_count = 9
    latest_start = max(0, transition_count - settle_frames)
    frames_dir.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(
        tempfile.mkdtemp(prefix=f".{frames_dir.name}.stage-", dir=frames_dir.parent)
    )
    try:
        with tempfile.TemporaryDirectory(prefix="collage-svg-") as svg_temp:
            svg_dir = Path(svg_temp)
            for frame in range(frame_count):
                destination = staging / f"frame-{frame:04d}.png"
                if frame < hold:
                    _render_source(old, destination, width, height)
                    continue
                if frame >= frame_count - hold:
                    _render_source(new, destination, width, height)
                    continue

                transition_index = frame - hold
                progress_by_panel: list[float] = []
                for rank in range(panel_count):
                    start = latest_start * rank / (panel_count - 1)
                    raw_progress = (transition_index - start + 1) / settle_frames
                    progress_by_panel.append(max(0.0, min(1.0, raw_progress)))

                svg_path = svg_dir / f"frame-{frame:04d}.svg"
                svg_path.write_text(
                    _svg_frame(old_uri, new_uri, width, height, progress_by_panel),
                    encoding="utf-8",
                )
                _render_source(svg_path, destination, width, height)

        if len(list(staging.glob("frame-*.png"))) != frame_count:
            raise RuntimeError("rendered frame set is incomplete")

        backup: Path | None = None
        if frames_dir.exists():
            if not frames_dir.is_dir() or frames_dir.is_symlink():
                raise ValueError("frames directory must be a real directory")
            backup = Path(
                tempfile.mkdtemp(prefix=f".{frames_dir.name}.backup-", dir=frames_dir.parent)
            )
            backup.rmdir()
            frames_dir.replace(backup)
        try:
            staging.replace(frames_dir)
        except Exception:
            if backup is not None and not frames_dir.exists():
                backup.replace(frames_dir)
            raise
        if backup is not None:
            shutil.rmtree(backup)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return frame_count


def encode_video(frames_dir: Path, output: Path, fps: int) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(
        prefix=f".{output.stem}.stage-", suffix=output.suffix, dir=output.parent
    )
    os.close(descriptor)
    temporary = Path(temporary_name)
    temporary.unlink()
    try:
        _run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-framerate",
                str(fps),
                "-i",
                str(frames_dir / "frame-%04d.png"),
                "-vf",
                "fps=24,format=yuv420p",
                "-map_metadata",
                "-1",
                "-an",
                "-c:v",
                "libx264",
                "-preset",
                "slow",
                "-crf",
                "18",
                "-movflags",
                "+faststart",
                str(temporary),
            ]
        )
        temporary.replace(output)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--old", type=Path, required=True)
    parser.add_argument("--new", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--frames-dir", type=Path, required=True)
    parser.add_argument("--width", type=int, default=1152)
    parser.add_argument("--height", type=int, default=768)
    parser.add_argument("--fps", type=int, default=12)
    parser.add_argument("--duration", type=float, default=2.5)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.width <= 0 or args.height <= 0 or args.fps <= 0 or args.duration <= 0:
        raise SystemExit("width, height, fps, and duration must be positive")
    if not args.old.is_file() or not args.new.is_file():
        raise SystemExit("both endpoint images must exist")
    build_frames(
        args.old,
        args.new,
        args.frames_dir,
        args.width,
        args.height,
        args.fps,
        args.duration,
    )
    encode_video(args.frames_dir, args.output, args.fps)


if __name__ == "__main__":
    main()
