from __future__ import annotations

from urllib.parse import urlsplit

from api.forge_runtime import handler as ForgeRuntimeHandler
from api.mirror_final import handler as MirrorFinalHandler
from api.mirror_runtime import handler as MirrorRuntimeHandler


class handler(ForgeRuntimeHandler, MirrorRuntimeHandler, MirrorFinalHandler):
    """One Vercel entrypoint with explicit, fail-closed runtime routing."""

    def _runtime_path(self) -> str:
        return urlsplit(self.path).path

    def _not_found(self) -> None:
        self._json(404, {"error": "runtime route not found"})

    def do_POST(self) -> None:
        path = self._runtime_path()
        if path == "/api/forge_runtime":
            ForgeRuntimeHandler.do_POST(self)
            return
        if path == "/api/mirror_runtime":
            MirrorRuntimeHandler.do_POST(self)
            return
        if path == "/api/mirror_final":
            MirrorFinalHandler.do_POST(self)
            return
        self._not_found()

    def do_GET(self) -> None:
        if self._runtime_path() == "/api/forge_runtime":
            ForgeRuntimeHandler.do_GET(self)
            return
        self._not_found()
