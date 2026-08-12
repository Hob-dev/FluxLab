from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass
from threading import Lock
from typing import Literal


SimulationPurpose = Literal["legacy", "live", "motion", "refine", "benchmark", "validation"]


@dataclass(frozen=True)
class JobContext:
    client_id: str = ""
    sequence: int = 0
    purpose: SimulationPurpose = "legacy"
    run_id: str = ""


class SimulationJobRegistry:
    """Small, bounded latest-wins registry for browser simulation requests."""

    def __init__(self, client_limit: int = 128, cancelled_limit: int = 256):
        self._client_limit = client_limit
        self._cancelled_limit = cancelled_limit
        self._latest_live: OrderedDict[str, int] = OrderedDict()
        self._cancelled: OrderedDict[tuple[str, str], None] = OrderedDict()
        self._lock = Lock()

    def register(self, context: JobContext) -> None:
        if context.purpose != "live" or not context.client_id:
            return
        with self._lock:
            latest = max(context.sequence, self._latest_live.get(context.client_id, -1))
            self._latest_live[context.client_id] = latest
            self._latest_live.move_to_end(context.client_id)
            while len(self._latest_live) > self._client_limit:
                self._latest_live.popitem(last=False)

    def cancel(self, client_id: str, run_id: str) -> None:
        if not client_id or not run_id:
            return
        with self._lock:
            key = (client_id, run_id)
            self._cancelled[key] = None
            self._cancelled.move_to_end(key)
            while len(self._cancelled) > self._cancelled_limit:
                self._cancelled.popitem(last=False)

    def is_cancelled(self, context: JobContext) -> bool:
        if context.purpose == "legacy":
            return False
        with self._lock:
            if context.client_id and context.run_id and (context.client_id, context.run_id) in self._cancelled:
                return True
            if context.purpose == "live" and context.client_id:
                return context.sequence < self._latest_live.get(context.client_id, context.sequence)
        return False


simulation_jobs = SimulationJobRegistry()
