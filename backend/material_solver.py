from __future__ import annotations

from collections import OrderedDict
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha256
import json
from threading import Lock
from time import perf_counter
from typing import Any, Callable, Iterator, Literal

import magpylib as magpy
import numpy as np
from magpylib_material_response import __version__ as material_response_version, disable_logging
import magpylib_material_response.demag as demag_module
from magpylib_material_response.demag import apply_demag
from magpylib_material_response.meshing import mesh_Cuboid
from magpylib_material_response.meshing_utils import cells_from_dimension
from scipy.spatial.transform import Rotation


MaterialQuality = Literal["preview", "refined"]
QUALITY_SETTINGS = {
    "preview": {"target": 96, "cap": 128},
    "refined": {"target": 384, "cap": 512},
}
CACHE_ENTRY_LIMIT = 32
CACHE_CELL_LIMIT = 4096

disable_logging()


# magpylib-material-response 0.4.0 starts and joins a polling thread for every
# timing context even after its log sink has been disabled. The threads do not
# participate in the solve, and on Windows they dominate small preview solves.
# Keep this narrow, version-guarded compatibility shim until the dependency can
# skip timing workers itself.
ORIGINAL_TIMELOG = demag_module.timelog


@contextmanager
def _silent_timelog(_message: str, min_log_time: float | None = None) -> Iterator[None]:
    del min_log_time
    yield


TIMING_THREADS_BYPASSED = material_response_version == "0.4.0"
if TIMING_THREADS_BYPASSED:
    demag_module.timelog = _silent_timelog


class MaterialSolveCancelled(RuntimeError):
    """Raised between solver stages when a request has become obsolete."""


@dataclass(frozen=True)
class MaterialSceneSolution:
    sources: tuple[Any, ...]
    body_results: tuple[dict[str, Any], ...]
    solver: dict[str, Any]


_cache: OrderedDict[str, MaterialSceneSolution] = OrderedDict()
_cache_lock = Lock()
_cache_cells = 0


def clear_material_cache() -> None:
    global _cache_cells
    with _cache_lock:
        _cache.clear()
        _cache_cells = 0


def material_cache_stats() -> dict[str, int]:
    with _cache_lock:
        return {
            "entries": len(_cache),
            "cells": _cache_cells,
            "entry_limit": CACHE_ENTRY_LIMIT,
            "cell_limit": CACHE_CELL_LIMIT,
        }


def material_scene_key(payload: Any) -> str:
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    return sha256(encoded).hexdigest()


def _allocate_cells(bodies: list[dict[str, Any]], quality: MaterialQuality) -> list[np.ndarray]:
    settings = QUALITY_SETTINGS[quality]
    volumes = np.asarray([np.prod(body["dimensions"]) for body in bodies], dtype=float)
    weights = volumes / volumes.sum() if volumes.sum() else np.full(len(bodies), 1 / len(bodies))
    allocations = np.maximum(1, np.rint(weights * settings["target"]).astype(int))

    def divisions_for(targets: np.ndarray) -> list[np.ndarray]:
        return [
            cells_from_dimension(body["dimensions"], int(target), strict_max=True)
            for body, target in zip(bodies, targets, strict=True)
        ]

    divisions = divisions_for(allocations)
    total = sum(int(np.prod(value)) for value in divisions)
    while total > settings["cap"] and allocations.sum() > len(bodies):
        scale = settings["cap"] / total * 0.97
        allocations = np.maximum(1, np.floor(allocations * scale).astype(int))
        divisions = divisions_for(allocations)
        total = sum(int(np.prod(value)) for value in divisions)
    return divisions


def _body_result(
    body: dict[str, Any],
    sources: list[Any],
    cell_count: int,
    mesh_divisions: np.ndarray,
) -> dict[str, Any]:
    polarizations = np.asarray([
        source.orientation.apply((0.0, 0.0, 0.0) if source.polarization is None else source.polarization)
        for source in sources
    ])
    magnitudes = np.linalg.norm(polarizations, axis=1) if len(polarizations) else np.zeros(1)
    peak = float(np.max(magnitudes))
    mean = float(np.mean(magnitudes))
    saturation = float(body["saturationReferenceT"])
    ratio = peak / saturation if saturation > 0 else float("inf")
    validity = "outside_linear_model" if ratio >= 1 else "near_limit" if ratio >= 0.75 else "valid"
    return {
        "id": body["id"],
        "cell_count": cell_count,
        "mesh_divisions": [int(value) for value in mesh_divisions],
        "mean_polarization_t": mean,
        "peak_polarization_t": peak,
        "saturation_ratio": ratio,
        "validity": validity,
    }


def _body_warnings(bodies: list[dict[str, Any]], results: tuple[dict[str, Any], ...]) -> list[str]:
    warnings: list[str] = []
    for body, result in zip(bodies, results, strict=True):
        if result["cell_count"] < 8:
            warnings.append(f"{body['name']} received only {result['cell_count']} mesh cells; use refined quality for design decisions.")
        if body["relativePermeability"] >= 100_000:
            warnings.append(f"{body['name']} uses an extremely high low-field permeability that is highly condition-sensitive.")
        if result["validity"] == "near_limit":
            warnings.append(f"{body['name']} is near its saturation reference; the constant-permeability approximation is weakening.")
        elif result["validity"] == "outside_linear_model":
            warnings.append(f"{body['name']} exceeds its saturation reference; this result is a linear extrapolation, not a saturated solution.")
    return warnings


def _attach_body_metadata(
    bodies: list[dict[str, Any]],
    results: tuple[dict[str, Any], ...],
) -> tuple[dict[str, Any], ...]:
    """Attach request-local IDs and recompute diagnostic-only saturation state."""
    attached: list[dict[str, Any]] = []
    for body, result in zip(bodies, results, strict=True):
        peak = float(result["peak_polarization_t"])
        saturation = float(body["saturationReferenceT"])
        ratio = peak / saturation if saturation > 0 else float("inf")
        attached.append({
            **result,
            "id": body["id"],
            "saturation_ratio": ratio,
            "validity": "outside_linear_model" if ratio >= 1 else "near_limit" if ratio >= 0.75 else "valid",
        })
    return tuple(attached)


def solve_soft_materials(
    permanent_sources: list[Any],
    bodies: list[dict[str, Any]],
    quality: MaterialQuality,
    cache_key: str,
    *,
    cache_policy: Literal["persistent", "transient"] = "persistent",
    should_cancel: Callable[[], bool] | None = None,
) -> MaterialSceneSolution:
    active = [body for body in bodies if body.get("visible", True)]
    if not active:
        return MaterialSceneSolution(
            tuple(permanent_sources),
            tuple(),
            {
                "mode": "permanent_only",
                "quality": quality,
                "cell_count": 0,
                "solve_ms": 0.0,
                "cached_solve_ms": 0.0,
                "cache_hit": False,
                "warnings": [],
                "engine": f"magpylib-material-response {material_response_version}",
                "timing_threads_bypassed": TIMING_THREADS_BYPASSED,
            },
        )

    global _cache_cells
    with _cache_lock:
        if should_cancel and should_cancel():
            raise MaterialSolveCancelled("The material solve was superseded before it started.")

        cached = _cache.get(cache_key) if cache_policy == "persistent" else None
        if cached is not None:
            _cache.move_to_end(cache_key)
            body_results = _attach_body_metadata(active, cached.body_results)
            diagnostics = {
                **cached.solver,
                "solve_ms": 0.0,
                "cached_solve_ms": cached.solver["solve_ms"],
                "cache_hit": True,
                "warnings": _body_warnings(active, body_results),
            }
            return MaterialSceneSolution(cached.sources, body_results, diagnostics)

        started = perf_counter()
        divisions = _allocate_cells(active, quality)
        soft_cells: list[Any] = []
        body_ranges: list[tuple[int, int]] = []
        susceptibilities: list[float] = []

        for body, subdivision in zip(active, divisions, strict=True):
            cuboid = magpy.magnet.Cuboid(
                position=np.asarray(body["position"], dtype=float) / 1000.0,
                orientation=Rotation.from_euler("xyz", body["rotation"], degrees=True),
                dimension=np.asarray(body["dimensions"], dtype=float) / 1000.0,
                polarization=(0.0, 0.0, 0.0),
            )
            meshed = mesh_Cuboid(cuboid, subdivision)
            cells = list(meshed.sources_all)
            start = len(soft_cells)
            soft_cells.extend(cells)
            body_ranges.append((start, len(soft_cells)))
            susceptibility = float(body["relativePermeability"]) - 1.0
            susceptibilities.extend([susceptibility] * len(cells))

        if permanent_sources:
            positions = np.asarray([cell.position for cell in soft_cells])
            external_fields = np.asarray(magpy.getB(permanent_sources, positions, sumup=True)).reshape(-1, 3)
            for cell, external_field in zip(soft_cells, external_fields, strict=True):
                cell.H_ext = external_field

        collection = magpy.Collection(*soft_cells, override_parent=True)
        solved = apply_demag(
            collection,
            susceptibility=susceptibilities,
            inplace=False,
            pairs_matching=True,
            min_log_time=0.05,
        )
        if should_cancel and should_cancel():
            raise MaterialSolveCancelled("The material solve completed after its request was superseded.")
        solved_soft = list(solved.sources_all)
        solved_sources = tuple([*permanent_sources, *solved_soft])
        body_results = tuple(
            _body_result(body, solved_soft[start:end], end - start, subdivision)
            for body, (start, end), subdivision in zip(active, body_ranges, divisions, strict=True)
        )
        warnings = _body_warnings(active, body_results)

        elapsed_ms = (perf_counter() - started) * 1000
        diagnostics = {
            "mode": "linear_material_response",
            "quality": quality,
            "cell_count": len(soft_cells),
            "solve_ms": elapsed_ms,
            "cached_solve_ms": 0.0,
            "cache_hit": False,
            "warnings": warnings,
            "engine": f"magpylib-material-response {material_response_version}",
            "timing_threads_bypassed": TIMING_THREADS_BYPASSED,
        }
        solution = MaterialSceneSolution(solved_sources, body_results, diagnostics)
        if cache_policy == "persistent":
            previous = _cache.pop(cache_key, None)
            if previous is not None:
                _cache_cells -= int(previous.solver["cell_count"])
            _cache[cache_key] = solution
            _cache_cells += len(soft_cells)
            _cache.move_to_end(cache_key)
            while len(_cache) > CACHE_ENTRY_LIMIT or _cache_cells > CACHE_CELL_LIMIT:
                _, evicted = _cache.popitem(last=False)
                _cache_cells -= int(evicted.solver["cell_count"])
        return solution
