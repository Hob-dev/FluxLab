from __future__ import annotations

from collections import OrderedDict
from threading import Lock
ENTRY_LIMIT = 32
POINT_LIMIT = 100_000

_cache: OrderedDict[str, tuple[tuple[tuple[float, float, float], ...], ...]] = OrderedDict()
_points = 0
_lock = Lock()


def clear_field_line_cache() -> None:
    global _points
    with _lock:
        _cache.clear()
        _points = 0


def field_line_cache_stats() -> dict[str, int]:
    with _lock:
        return {
            "entries": len(_cache),
            "points": _points,
            "entry_limit": ENTRY_LIMIT,
            "point_limit": POINT_LIMIT,
        }


def get_field_lines(key: str) -> list[list[list[float]]] | None:
    with _lock:
        value = _cache.get(key)
        if value is None:
            return None
        _cache.move_to_end(key)
        return [[list(point) for point in line] for line in value]


def put_field_lines(key: str, lines: list[list[list[float]]]) -> None:
    global _points
    frozen = tuple(tuple(tuple(float(axis) for axis in point) for point in line) for line in lines)
    point_count = sum(len(line) for line in frozen)
    with _lock:
        previous = _cache.pop(key, None)
        if previous is not None:
            _points -= sum(len(line) for line in previous)
        _cache[key] = frozen
        _points += point_count
        _cache.move_to_end(key)
        while len(_cache) > ENTRY_LIMIT or _points > POINT_LIMIT:
            _, evicted = _cache.popitem(last=False)
            _points -= sum(len(line) for line in evicted)
