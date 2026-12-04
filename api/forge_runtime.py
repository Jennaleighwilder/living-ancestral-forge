from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from ancestral_forge.run_contracts import FeedRequestV1  # noqa: E402
from ancestral_forge.web_runtime import build_web_run  # noqa: E402


MAX_REQUEST_BYTES = 1_024


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: bytes, content_type: str, **headers: str) -> None:
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(body)))
        self.send_header("cache-control", "no-store")
        for name, value in headers.items():
            self.send_header(name.replace("_", "-"), value)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, value: object) -> None:
        self._send(
            status,
            json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode(),
            "application/json; charset=utf-8",
        )

    def _request(self, value: object) -> FeedRequestV1:
        if not isinstance(value, dict) or set(value) != {"seed", "narrative_focus"}:
            raise ValueError("request must contain only seed and narrative_focus")
        return FeedRequestV1(value["seed"], value["narrative_focus"])

    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("content-length", "0"))
            if not 0 < length <= MAX_REQUEST_BYTES:
                raise ValueError("request body must be 1..1024 bytes")
            request = self._request(json.loads(self.rfile.read(length)))
            built = build_web_run(request)
            response = dict(built.response)
            response["download_url"] = "/api/forge_runtime?" + urlencode({
                "seed": request.seed,
                "narrative_focus": request.narrative_focus,
                "run_id": response["run_id"],
                "download": 1,
            })
            self._json(200, response)
        except (json.JSONDecodeError, TypeError, ValueError) as error:
            self._json(400, {"error": str(error)})
        except Exception as error:
            print(json.dumps({"event": "forge_runtime_failed", "error": repr(error)}), file=sys.stderr)
            self._json(500, {"error": "Forge runtime failed before producing a sealed result"})

    def do_GET(self) -> None:
        try:
            query = parse_qs(urlsplit(self.path).query, strict_parsing=True)
            if set(query) != {"seed", "narrative_focus", "run_id", "download"}:
                raise ValueError("download query is incomplete")
            if any(len(values) != 1 for values in query.values()) or query["download"] != ["1"]:
                raise ValueError("download query is ambiguous")
            request = FeedRequestV1(int(query["seed"][0]), query["narrative_focus"][0])
            built = build_web_run(request)
            run_id = built.response["run_id"]
            if query["run_id"][0] != run_id:
                self._json(409, {"error": "download request does not match the recomputed run"})
                return
            self._send(
                200,
                built.archive_bytes,
                "application/zip",
                content_disposition=f'attachment; filename="forge-{run_id[7:19]}-bundle.zip"',
                x_forge_sha256=built.archive_sha256,
            )
        except (TypeError, ValueError) as error:
            self._json(400, {"error": str(error)})
        except Exception as error:
            print(json.dumps({"event": "forge_archive_failed", "error": repr(error)}), file=sys.stderr)
            self._json(500, {"error": "Forge archive failed before producing a verified bundle"})
