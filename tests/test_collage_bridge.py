from __future__ import annotations

import json
import hashlib
import os
import re
import runpy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "media" / "build_collage_bridge.py"
MANIFEST = ROOT / "media" / "stop-motion" / "preproduction" / "previsual-manifest-v1.json"


def _write_solid_svg(path: Path, color: str) -> None:
    path.write_text(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"120\" height=\"80\" viewBox=\"0 0 120 80\">"
        f"<rect width=\"120\" height=\"80\" fill=\"{color}\"/>"
        "</svg>\n",
        encoding="utf-8",
    )


def _rgb_bytes(path: Path) -> bytes:
    result = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(path),
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "pipe:1",
        ],
        check=True,
        capture_output=True,
    )
    return result.stdout


def _rgb_md5(path: Path, *, frame: int | None = None, scale: bool = False) -> str:
    filters: list[str] = []
    if frame is not None:
        filters.append(f"select=eq(n\\,{frame})")
    if scale:
        filters.extend(
            [
                "scale=1152:768:force_original_aspect_ratio=increase",
                "crop=1152:768",
            ]
        )
    command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(path)]
    if filters:
        command.extend(["-vf", ",".join(filters)])
    if frame is not None:
        command.extend(["-fps_mode", "passthrough"])
    command.extend(["-frames:v", "1", "-pix_fmt", "rgb24", "-f", "md5", "-"])
    result = subprocess.run(command, check=True, text=True, capture_output=True)
    match = re.fullmatch(r"MD5=([0-9a-f]{32})\n?", result.stdout)
    if match is None:
        raise AssertionError(f"unexpected ffmpeg MD5 output: {result.stdout!r}")
    return match.group(1)


class CollageBridgeIntegrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.work = Path(self.tempdir.name)
        old_svg = self.work / "old.svg"
        new_svg = self.work / "new.svg"
        self.old = self.work / "old.png"
        self.new = self.work / "new.png"
        self.frames = self.work / "frames"
        self.output = self.work / "bridge.mp4"
        _write_solid_svg(old_svg, "#ff0000")
        _write_solid_svg(new_svg, "#0000ff")
        subprocess.run(["rsvg-convert", "--output", str(self.old), str(old_svg)], check=True)
        subprocess.run(["rsvg-convert", "--output", str(self.new), str(new_svg)], check=True)

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def _run_builder(self) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                sys.executable,
                str(SCRIPT),
                "--old",
                str(self.old),
                "--new",
                str(self.new),
                "--output",
                str(self.output),
                "--frames-dir",
                str(self.frames),
                "--width",
                "120",
                "--height",
                "80",
                "--fps",
                "12",
                "--duration",
                "1",
            ],
            text=True,
            capture_output=True,
        )

    def test_replaces_exact_endpoints_with_unblended_collage_fragments(self) -> None:
        result = self._run_builder()
        self.assertEqual(result.returncode, 0, result.stderr)

        generated = sorted(self.frames.glob("frame-*.png"))
        self.assertEqual(len(generated), 12)
        old_rgb = b"\xff\x00\x00" * (120 * 80)
        new_rgb = b"\x00\x00\xff" * (120 * 80)
        self.assertEqual(_rgb_bytes(generated[0]), old_rgb)
        self.assertEqual(_rgb_bytes(generated[-1]), new_rgb)

        middle = _rgb_bytes(generated[6])
        pixels = [middle[index : index + 3] for index in range(0, len(middle), 3)]
        red_fragments = sum(pixel[0] > 240 and pixel[1] < 15 and pixel[2] < 15 for pixel in pixels)
        blue_fragments = sum(pixel[2] > 240 and pixel[0] < 15 and pixel[1] < 15 for pixel in pixels)
        self.assertGreater(red_fragments, len(pixels) // 10)
        self.assertGreater(blue_fragments, len(pixels) // 10)

    def test_encodes_a_silent_24fps_video_at_the_requested_size(self) -> None:
        result = self._run_builder()
        self.assertEqual(result.returncode, 0, result.stderr)

        probe = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration:stream=codec_type,width,height,avg_frame_rate",
                "-of",
                "json",
                str(self.output),
            ],
            check=True,
            text=True,
            capture_output=True,
        )
        metadata = json.loads(probe.stdout)
        self.assertAlmostEqual(float(metadata["format"]["duration"]), 1.0, places=2)
        self.assertEqual(
            metadata["streams"],
            [
                {
                    "codec_type": "video",
                    "width": 120,
                    "height": 80,
                    "avg_frame_rate": "24/1",
                }
            ],
        )

    def test_real_endpoints_are_bound_to_parent_video_frames_and_scaled_collage_frames(self) -> None:
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        bridge = manifest["authored_collage"]["room_01_collage_bridge_authored_v1"]
        self.assertIn("endpoint_provenance", bridge)
        provenance = bridge["endpoint_provenance"]

        expected = {
            "old": {
                "parent_video_path": "media/stop-motion/preproduction/grok/room-01-major-awakening-authored-v1.mp4",
                "frame_index_zero_based": 143,
                "extraction_recipe": "decode primary video stream and select frame n=143",
                "endpoint_path": "media/stop-motion/preproduction/review/room-01/collage-bridge-old-endpoint-v1.png",
                "scaled_frame_path": "media/stop-motion/preproduction/authored/room-01-collage-bridge-v1/frames/frame-0000.png",
            },
            "new": {
                "parent_video_path": "media/stop-motion/preproduction/grok/room-01-three-eye-reveal-authored-v1.mp4",
                "frame_index_zero_based": 0,
                "extraction_recipe": "decode primary video stream and select frame n=0",
                "endpoint_path": "media/stop-motion/preproduction/review/room-01/collage-bridge-new-endpoint-v1.png",
                "scaled_frame_path": "media/stop-motion/preproduction/authored/room-01-collage-bridge-v1/frames/frame-0029.png",
            },
        }
        self.assertEqual(
            bridge["scaling_recipe"],
            "scale=1152:768:force_original_aspect_ratio=increase,crop=1152:768",
        )
        for name, paths in expected.items():
            recorded = provenance[name]
            for key, value in paths.items():
                self.assertEqual(recorded[key], value)
            parent = ROOT / recorded["parent_video_path"]
            endpoint = ROOT / recorded["endpoint_path"]
            scaled_frame = ROOT / recorded["scaled_frame_path"]
            self.assertEqual(
                recorded["parent_video_sha256"],
                hashlib.sha256(parent.read_bytes()).hexdigest(),
            )
            self.assertEqual(
                recorded["endpoint_sha256"],
                hashlib.sha256(endpoint.read_bytes()).hexdigest(),
            )
            native_md5 = _rgb_md5(parent, frame=recorded["frame_index_zero_based"])
            self.assertEqual(native_md5, recorded["native_rgb_md5"])
            self.assertEqual(_rgb_md5(endpoint), native_md5)
            scaled_md5 = _rgb_md5(endpoint, scale=True)
            self.assertEqual(scaled_md5, recorded["scaled_rgb_md5"])
            self.assertEqual(_rgb_md5(scaled_frame), scaled_md5)

    def test_failed_render_preserves_the_previous_frame_set(self) -> None:
        self.frames.mkdir()
        previous = self.frames / "frame-0000.png"
        previous.write_bytes(b"previous-good-frame")
        corrupt = self.work / "corrupt.png"
        corrupt.write_bytes(b"not a png")
        self.old = corrupt

        result = self._run_builder()

        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(previous.exists(), "failed rendering deleted the last valid frame set")
        self.assertEqual(previous.read_bytes(), b"previous-good-frame")
        self.assertEqual(sorted(self.frames.iterdir()), [previous])

    def test_rejects_svg_endpoints_before_touching_existing_frames(self) -> None:
        self.frames.mkdir()
        previous = self.frames / "frame-0000.png"
        previous.write_bytes(b"previous-good-frame")
        unsupported = self.work / "unsupported.svg"
        _write_solid_svg(unsupported, "#00ff00")
        self.old = unsupported

        result = self._run_builder()

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unsupported collage endpoint format: .svg", result.stderr)
        self.assertTrue(previous.exists(), "endpoint validation deleted the last valid frame set")
        self.assertEqual(previous.read_bytes(), b"previous-good-frame")

    def test_rejects_unmanaged_frame_directory_entries_without_deleting_them(self) -> None:
        self.frames.mkdir()
        previous = self.frames / "frame-0000.png"
        previous.write_bytes(b"previous-good-frame")
        sentinel = self.frames / "endpoint-receipt.txt"
        sentinel.write_text("keep me", encoding="utf-8")

        result = self._run_builder()

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("frames directory contains unmanaged entries", result.stderr)
        self.assertEqual(previous.read_bytes(), b"previous-good-frame")
        self.assertEqual(sentinel.read_text(encoding="utf-8"), "keep me")

    def test_failed_encode_preserves_the_previous_video(self) -> None:
        namespace = runpy.run_path(str(SCRIPT))
        encode_video = namespace["encode_video"]
        self.frames.mkdir()
        (self.frames / "frame-0000.png").write_bytes(b"placeholder")
        self.output.write_bytes(b"previous-good-video")
        fake_bin = self.work / "fake-bin"
        fake_bin.mkdir()
        fake_ffmpeg = fake_bin / "ffmpeg"
        fake_ffmpeg.write_text(
            "#!/bin/sh\nfor final_arg do :; done\nprintf 'partial-video' > \"$final_arg\"\nexit 1\n",
            encoding="utf-8",
        )
        fake_ffmpeg.chmod(0o755)
        original_path = os.environ["PATH"]
        os.environ["PATH"] = f"{fake_bin}:{original_path}"
        try:
            with self.assertRaises(subprocess.CalledProcessError):
                encode_video(self.frames, self.output, 12)
        finally:
            os.environ["PATH"] = original_path

        self.assertEqual(self.output.read_bytes(), b"previous-good-video")


if __name__ == "__main__":
    unittest.main()
