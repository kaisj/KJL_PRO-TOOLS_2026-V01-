"""Shared errors for CAD domain services."""
from __future__ import annotations


class ServiceError(Exception):
    """Domain error carrying the HTTP status expected by the API layer."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code
