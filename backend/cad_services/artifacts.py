"""Generated downloadable artifacts returned by CAD export services."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class GeneratedFile:
    stream: Any
    mimetype: str
    filename: str
