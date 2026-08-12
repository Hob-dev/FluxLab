from __future__ import annotations

from math import cos, pi, sin
from time import perf_counter
from typing import Any, Callable, Literal

import magpylib as magpy
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, field_validator
from scipy.spatial.transform import Rotation

from backend.field_line_cache import field_line_cache_stats, get_field_lines, put_field_lines
from backend.material_solver import (
    MaterialSolveCancelled,
    material_cache_stats,
    material_response_version,
    material_scene_key,
    solve_soft_materials,
)
from backend.project_library import GitHubProjectLibrary, ProjectLibraryError
from backend.simulation_jobs import JobContext, simulation_jobs


class Magnet(BaseModel):
    id: str
    name: str
    shape: Literal["cylinder", "cuboid"]
    position: list[float] = Field(min_length=3, max_length=3)
    rotation: list[float] = Field(min_length=3, max_length=3)
    dimensions: list[float]
    remanence: float = 1200.0
    materialId: str = "custom"
    gradeId: str = "custom"
    remanenceBand: Literal["low", "average", "high"] = "average"
    temperatureC: float = 20.0
    polarity: int = 1
    visible: bool = True


class Sensor(BaseModel):
    id: str
    name: str
    position: list[float] = Field(min_length=3, max_length=3)
    rotation: list[float] = Field(min_length=3, max_length=3)
    sensing_offset: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0], min_length=3, max_length=3)
    sensing_offsets: list[list[float]] | None = None


class SoftMagneticBody(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    id: str
    name: str
    shape: Literal["plate"] = "plate"
    position: list[float] = Field(min_length=3, max_length=3)
    rotation: list[float] = Field(min_length=3, max_length=3)
    dimensions: list[float] = Field(min_length=3, max_length=3)
    materialId: str
    relativePermeability: float = Field(ge=1)
    saturationReferenceT: float = Field(gt=0)
    coercivityAm: float = Field(default=0, ge=0)
    referenceTemperatureC: float = 20
    sourceName: str = ""
    sourceUrl: str = ""
    notes: str = ""
    visible: bool = True

    @field_validator("dimensions")
    @classmethod
    def dimensions_must_be_positive(cls, value: list[float]):
        if any(dimension <= 0 for dimension in value):
            raise ValueError("Soft magnetic plate dimensions must be positive")
        return value


class SimulationRequest(BaseModel):
    magnets: list[Magnet]
    soft_bodies: list[SoftMagneticBody] = Field(default_factory=list)
    sensors: list[Sensor] = Field(default_factory=list)
    plane: Literal["xy", "xz", "yz"] = "xy"
    plane_offset: float = 0.0
    span: float = 24.0
    resolution: int = Field(default=13, ge=7, le=25)
    vector_plane: bool = True
    field_lines: bool = True
    material_quality: Literal["preview", "refined"] = "preview"
    request_context: "SimulationRequestContext | None" = None


class SimulationRequestContext(BaseModel):
    client_id: str = Field(default="", max_length=80)
    sequence: int = Field(default=0, ge=0)
    purpose: Literal["legacy", "live", "motion", "refine", "benchmark", "validation"] = "legacy"
    run_id: str = Field(default="", max_length=80)


class SimulationCancelRequest(BaseModel):
    client_id: str = Field(min_length=1, max_length=80)
    run_id: str = Field(min_length=1, max_length=80)


class GitHubConnectRequest(BaseModel):
    repository: str = Field(min_length=3, max_length=180)
    create_if_missing: bool = False


class ProjectCheckpointRequest(BaseModel):
    project_id: str = Field(min_length=8, max_length=80)
    project_name: str = Field(min_length=1, max_length=80)
    project: dict[str, Any]
    message: str | None = Field(default=None, max_length=120)
    push: bool = True


class ProjectRestoreRequest(BaseModel):
    project_id: str = Field(min_length=8, max_length=80)
    commit: str = Field(min_length=7, max_length=40)


app = FastAPI(title="FluxLab Magpylib API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:3000", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)
project_library = GitHubProjectLibrary()


def project_library_error(error: ProjectLibraryError):
    raise HTTPException(status_code=400, detail=str(error)) from error


def build_sources(models: list[Magnet]):
    sources = []
    for item in models:
        if not item.visible:
            continue
        position = np.asarray(item.position, dtype=float) / 1000.0
        orientation = Rotation.from_euler("xyz", item.rotation, degrees=True)
        polarization = (0.0, 0.0, item.polarity * item.remanence / 1000.0)
        if item.shape == "cylinder":
            diameter, height = item.dimensions[:2]
            source = magpy.magnet.Cylinder(
                position=position,
                orientation=orientation,
                dimension=(diameter / 1000.0, height / 1000.0),
                polarization=polarization,
            )
        else:
            dx, dy, dz = item.dimensions[:3]
            source = magpy.magnet.Cuboid(
                position=position,
                orientation=orientation,
                dimension=(dx / 1000.0, dy / 1000.0, dz / 1000.0),
                polarization=polarization,
            )
        sources.append(source)
    return sources


def sample_field(sources, points_mm: np.ndarray) -> np.ndarray:
    if not sources:
        return np.zeros_like(points_mm, dtype=float).reshape(-1, 3)
    values = magpy.getB(sources, points_mm / 1000.0, sumup=True)
    return np.asarray(values, dtype=float).reshape(-1, 3) * 1000.0


def plane_points(plane: str, offset: float, span: float, resolution: int):
    axis = np.linspace(-span / 2, span / 2, resolution)
    aa, bb = np.meshgrid(axis, axis)
    if plane == "xy":
        pts = np.column_stack((aa.ravel(), bb.ravel(), np.full(aa.size, offset)))
    elif plane == "xz":
        pts = np.column_stack((aa.ravel(), np.full(aa.size, offset), bb.ravel()))
    else:
        pts = np.column_stack((np.full(aa.size, offset), aa.ravel(), bb.ravel()))
    return pts


def field_line_seed_points(magnets: list[Magnet]) -> np.ndarray:
    active_magnets = [magnet for magnet in magnets if magnet.visible][:5]
    if not active_magnets:
        return np.empty((0, 3), dtype=float)

    seed_budget = min(24, 8 * len(active_magnets))
    seeds_per_magnet, extra_seeds = divmod(seed_budget, len(active_magnets))
    seeds = []
    for index, magnet in enumerate(active_magnets):
        seed_count = seeds_per_magnet + (1 if index < extra_seeds else 0)
        radius = (magnet.dimensions[0] if magnet.shape == "cylinder" else max(magnet.dimensions[:2])) * 0.7
        rot = Rotation.from_euler("xyz", magnet.rotation, degrees=True)
        for angle in np.linspace(0, 2 * pi, seed_count, endpoint=False):
            local = np.array([radius * cos(angle), radius * sin(angle), magnet.dimensions[-1] * 0.6])
            seeds.append(np.asarray(magnet.position) + rot.apply(local))
    return np.asarray(seeds, dtype=float)


class SimulationCancelled(RuntimeError):
    """Raised when a request no longer represents the current client state."""


def trace_lines(
    sources,
    magnets: list[Magnet],
    span: float,
    should_cancel: Callable[[], bool] | None = None,
):
    if not sources:
        return []

    seed_array = field_line_seed_points(magnets)
    if len(seed_array) == 0:
        return []

    bound = max(20.0, span * 1.15)
    step = max(0.22, span / 75)
    direction_paths = []
    for direction in (-1.0, 1.0):
        points = seed_array.copy()
        paths = [[point.tolist()] for point in points]
        active = np.ones(len(points), dtype=bool)
        for _ in range(90):
            if should_cancel and should_cancel():
                raise SimulationCancelled("Field-line tracing was superseded.")
            indices = np.flatnonzero(active)
            if len(indices) == 0:
                break
            fields = sample_field(sources, points[indices])
            strengths = np.linalg.norm(fields, axis=1)
            valid_strength = strengths >= 0.005
            next_points = points[indices].copy()
            next_points[valid_strength] += direction * step * fields[valid_strength] / strengths[valid_strength, None]
            in_bounds = np.all(np.abs(next_points) <= bound, axis=1)
            valid = valid_strength & in_bounds
            for local_index, global_index in enumerate(indices):
                if valid[local_index]:
                    points[global_index] = next_points[local_index]
                    paths[global_index].append(next_points[local_index].tolist())
                else:
                    active[global_index] = False
        direction_paths.append(paths)

    lines = []
    for index in range(len(seed_array)):
        combined = list(reversed(direction_paths[0][index]))[:-1] + direction_paths[1][index]
        if len(combined) > 5:
            lines.append(combined)
    return lines


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "engine": "magpylib",
        "version": magpy.__version__,
        "material_engine": "magpylib-material-response",
        "material_version": material_response_version,
    }


@app.get("/api/project-library/status")
def project_library_status(mode: Literal["local", "full"] = "full"):
    return project_library.status(local_only=mode == "local")


@app.post("/api/project-library/connect")
def connect_project_library(request: GitHubConnectRequest):
    try:
        return project_library.connect(request.repository, request.create_if_missing)
    except ProjectLibraryError as error:
        project_library_error(error)


@app.post("/api/project-library/disconnect")
def disconnect_project_library():
    try:
        return project_library.disconnect()
    except ProjectLibraryError as error:
        project_library_error(error)


@app.post("/api/project-library/checkpoint")
def checkpoint_project(request: ProjectCheckpointRequest):
    try:
        return project_library.checkpoint(
            request.project_id,
            request.project_name,
            request.project,
            request.message,
            request.push,
        )
    except ProjectLibraryError as error:
        project_library_error(error)


@app.get("/api/project-library/history/{project_id}")
def project_history(project_id: str, limit: int = 50):
    try:
        return {"versions": project_library.history(project_id, limit)}
    except ProjectLibraryError as error:
        project_library_error(error)


@app.get("/api/project-library/projects")
def project_library_projects():
    try:
        return {"projects": project_library.projects()}
    except ProjectLibraryError as error:
        project_library_error(error)


@app.get("/api/project-library/projects/{project_id}")
def open_library_project(project_id: str):
    try:
        return {"project": project_library.read_project(project_id)}
    except ProjectLibraryError as error:
        project_library_error(error)


@app.post("/api/project-library/restore")
def restore_project(request: ProjectRestoreRequest):
    try:
        return {"project": project_library.restore(request.project_id, request.commit)}
    except ProjectLibraryError as error:
        project_library_error(error)


@app.post("/api/project-library/push")
def push_project_library():
    try:
        return project_library.push()
    except ProjectLibraryError as error:
        project_library_error(error)


@app.post("/api/project-library/sync")
def sync_project_library():
    try:
        return project_library.sync()
    except ProjectLibraryError as error:
        project_library_error(error)


@app.post("/api/simulation-jobs/cancel")
def cancel_simulation_job(request: SimulationCancelRequest):
    simulation_jobs.cancel(request.client_id, request.run_id)
    return {"cancelled": True}


@app.post("/api/simulate")
def simulate(request: SimulationRequest):
    total_started = perf_counter()
    stage_started = total_started
    context_model = request.request_context or SimulationRequestContext()
    context = JobContext(
        client_id=context_model.client_id,
        sequence=context_model.sequence,
        purpose=context_model.purpose,
        run_id=context_model.run_id,
    )
    simulation_jobs.register(context)

    def should_cancel() -> bool:
        return simulation_jobs.is_cancelled(context)

    def require_current() -> None:
        if should_cancel():
            raise HTTPException(status_code=409, detail="obsolete_simulation_request")

    require_current()
    permanent_sources = build_sources(request.magnets)
    build_sources_ms = (perf_counter() - stage_started) * 1000
    stage_started = perf_counter()
    soft_payload = [body.model_dump() for body in request.soft_bodies]
    active_soft = [body for body in soft_payload if body["visible"]]
    material_payload = {
        "magnets": [
            {
                "shape": magnet.shape,
                "position": magnet.position,
                "rotation": magnet.rotation,
                "dimensions": magnet.dimensions,
                "remanence": magnet.remanence,
                "polarity": magnet.polarity,
            }
            for magnet in request.magnets if magnet.visible
        ],
        "soft_bodies": [
            {
                "position": body["position"],
                "rotation": body["rotation"],
                "dimensions": body["dimensions"],
                "relativePermeability": body["relativePermeability"],
            }
            for body in active_soft
        ],
        "quality": request.material_quality if active_soft else "permanent_only",
    }
    cache_key = material_scene_key(material_payload)
    cache_policy = "transient" if context.purpose in {"motion", "validation"} else "persistent"
    try:
        material_solution = solve_soft_materials(
            permanent_sources,
            soft_payload,
            request.material_quality,
            cache_key,
            cache_policy=cache_policy,
            should_cancel=should_cancel,
        )
    except MaterialSolveCancelled as error:
        raise HTTPException(status_code=409, detail="obsolete_simulation_request") from error
    material_ms = (perf_counter() - stage_started) * 1000
    stage_started = perf_counter()
    require_current()
    sources = list(material_solution.sources)
    sensor_fields = {}
    if request.sensors:
        sensor_positions: list[np.ndarray] = []
        sensor_slices: list[tuple[int, int]] = []
        for sensor in request.sensors:
            sensor_rotation = Rotation.from_euler("xyz", sensor.rotation, degrees=True)
            offsets = sensor.sensing_offsets or [sensor.sensing_offset]
            if any(len(offset) != 3 for offset in offsets):
                raise ValueError("Each sensing offset must contain exactly three coordinates")
            start = len(sensor_positions)
            sensor_positions.extend(
                np.asarray(sensor.position, dtype=float)
                + sensor_rotation.apply(np.asarray(offset, dtype=float))
                for offset in offsets
            )
            sensor_slices.append((start, len(sensor_positions)))

        position_array = np.asarray(sensor_positions, dtype=float)
        global_fields = sample_field(sources, position_array)
        for sensor, (start, end) in zip(request.sensors, sensor_slices, strict=True):
            sensor_rotation = Rotation.from_euler("xyz", sensor.rotation, degrees=True)
            site_positions = position_array[start:end]
            site_global = global_fields[start:end]
            site_local = sensor_rotation.inv().apply(site_global)
            channels = [
                {
                    "local": local.tolist(),
                    "global": global_field.tolist(),
                    "sample_position": position.tolist(),
                }
                for local, global_field, position in zip(site_local, site_global, site_positions, strict=True)
            ]
            sensor_fields[sensor.id] = {
                "local": np.mean(site_local, axis=0).tolist(),
                "global": np.mean(site_global, axis=0).tolist(),
                "sample_position": np.mean(site_positions, axis=0).tolist(),
                "channel_fields": channels,
            }
    sensors_ms = (perf_counter() - stage_started) * 1000
    stage_started = perf_counter()
    require_current()

    if request.vector_plane:
        points = plane_points(request.plane, request.plane_offset, request.span, request.resolution)
        vectors = sample_field(sources, points)
        magnitudes = np.linalg.norm(vectors, axis=1)
    else:
        points = np.empty((0, 3), dtype=float)
        vectors = np.empty((0, 3), dtype=float)
        magnitudes = np.empty((0,), dtype=float)
    plane_ms = (perf_counter() - stage_started) * 1000
    stage_started = perf_counter()
    require_current()

    line_cache_hit = False
    lines: list[list[list[float]]] = []
    if request.field_lines:
        line_key = material_scene_key({
            "material_scene": cache_key,
            "span": request.span,
            "tracer": "normalized-v1-24x90",
        })
        if cache_policy == "persistent":
            cached_lines = get_field_lines(line_key)
            if cached_lines is not None:
                lines = cached_lines
                line_cache_hit = True
        if not line_cache_hit:
            try:
                lines = trace_lines(sources, request.magnets, request.span, should_cancel)
            except SimulationCancelled as error:
                raise HTTPException(status_code=409, detail="obsolete_simulation_request") from error
            if cache_policy == "persistent" and not should_cancel():
                put_field_lines(line_key, lines)
    field_lines_ms = (perf_counter() - stage_started) * 1000
    total_ms = (perf_counter() - total_started) * 1000

    return {
        "sensor_fields": sensor_fields,
        "plane": {
            "points": points.tolist(),
            "vectors": vectors.tolist(),
            "magnitudes": magnitudes.tolist(),
        },
        "lines": lines,
        "engine": f"Magpylib {magpy.__version__}",
        "soft_material_results": list(material_solution.body_results),
        "material_solver": material_solution.solver,
        "diagnostics": {
            "stages_ms": {
                "build_sources": build_sources_ms,
                "material": material_ms,
                "sensors": sensors_ms,
                "vector_plane": plane_ms,
                "field_lines": field_lines_ms,
                "total": total_ms,
            },
            "field_line_cache_hit": line_cache_hit,
            "material_cache": material_cache_stats(),
            "field_line_cache": field_line_cache_stats(),
            "request_purpose": context.purpose,
            "cache_policy": cache_policy,
        },
    }
