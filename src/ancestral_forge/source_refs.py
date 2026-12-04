from __future__ import annotations

import ast
import hashlib
import inspect
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
# Every component contains a name character. Colons, separators, controls and
# non-ASCII characters are absent from the component alphabet.
_SEGMENT = r"[.]*[A-Za-z0-9_-][A-Za-z0-9._-]*"
SOURCE_PATH_PATTERN = rf"^(?:{_SEGMENT}/)*{_SEGMENT}[.]py(?![^\n]|\n)"


@dataclass(frozen=True)
class SourceRefV1:
    path: str
    start_line: int
    end_line: int
    file_sha256: str

    def __post_init__(self) -> None:
        if not isinstance(self.path, str) or not re.fullmatch(SOURCE_PATH_PATTERN, self.path):
            raise ValueError("source path must be a relative POSIX Python file path")
        if type(self.start_line) is not int or type(self.end_line) is not int:
            raise ValueError("source line numbers must be integers")
        if not 1 <= self.start_line <= self.end_line:
            raise ValueError("invalid source line span")
        if not re.fullmatch(r"[0-9a-f]{64}", self.file_sha256):
            raise ValueError("invalid source file SHA-256")


@lru_cache(maxsize=32)
def _source_index(raw: bytes) -> tuple[str, dict[tuple[str, int], int]]:
    """Index a byte snapshot so a span and its digest always describe the same file."""
    spans = {}
    for node in ast.walk(ast.parse(raw)):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            start = min([node.lineno, *(d.lineno for d in node.decorator_list)])
            spans[node.name, start] = node.end_lineno
    return hashlib.sha256(raw).hexdigest(), spans


def source_ref_for(symbol: object, source_root: Path = REPOSITORY_ROOT) -> SourceRefV1:
    if inspect.ismethod(symbol):
        symbol = symbol.__func__
    if not (inspect.isfunction(symbol) or inspect.isclass(symbol)):
        raise TypeError("source_symbol must be a Python function or class")
    filename = inspect.getsourcefile(symbol)
    if filename is None:
        raise ValueError("source_symbol has no Python source file")
    path = Path(filename).resolve(strict=True)
    relative = path.relative_to(Path(source_root).resolve(strict=True)).as_posix()
    if inspect.isfunction(symbol):
        name, start = symbol.__code__.co_name, symbol.__code__.co_firstlineno
    else:
        name, start = symbol.__name__, inspect.getsourcelines(symbol)[1]
    digest, spans = _source_index(path.read_bytes())
    if (name, start) not in spans:
        raise ValueError("source_symbol does not resolve to a definition in the current file")
    return SourceRefV1(relative, start, spans[name, start], digest)
