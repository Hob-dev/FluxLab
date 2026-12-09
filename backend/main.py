from __future__ import annotations

import asyncio
import os
from hashlib import sha256
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from math import cos, pi, sin
from time import perf_counter
from typing import Any, Callable, Literal

import magpylib as magpy
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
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
from backend.motion_load import permanent_load, target_index
from backend.simulation_jobs import JobContext, simulation_jobs
from backend.nonlinear_client import nonlinear_enabled, solve_cpu_materials, NonlinearWorkerError, cpu_worker


# Gmsh/OpenCASCADE installs signal handlers and owns process-global state.
# A single worker process keeps those constraints away from FastAPI's thread
# pool while also preventing a complex STEP import from blocking simulations.
MAX_CAD_UPLOAD_BYTES = 50 * 1024 * 1024
_CAD_IMPORT_EXECUTOR: ProcessPoolExecutor | None = None


def _import_step_in_worker(file_name: str, content: bytes):
    # Keep Gmsh/OpenCASCADE optional at API startup. Some managed Windows
    # machines block gmsh's unsigned native DLL while still allowing every
    # existing FluxLab project and magnetic simulation to run normally.
    from backend.cad_import import import_step_bytes
    return import_step_bytes(file_name, content)


def _cad_import_executor():
    global _CAD_IMPORT_EXECUTOR
    if _CAD_IMPORT_EXECUTOR is None:
        _CAD_IMPORT_EXECUTOR = ProcessPoolExecutor(max_workers=1)
    return _CAD_IMPORT_EXECUTOR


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


class CadCylinderGeometry(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    kind: Literal["cylinder"]
    centerMm: list[float] = Field(min_length=3, max_length=3)
    axis: list[float] = Field(min_length=3, max_length=3)
    diameterMm: float = Field(gt=0)
    heightMm: float = Field(gt=0)

    @field_validator("axis")
    @classmethod
    def nonzero_axis(cls, value):
        if np.linalg.norm(value) < 1e-12:
            raise ValueError("Physical cylinder axis cannot be zero")
        return value


class CadStepGeometry(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    kind: Literal["step"]
    text: str = Field(max_length=10_000_000)
    originMm: list[float] = Field(min_length=3, max_length=3)

    @field_validator("text")
    @classmethod
    def step_header(cls, value):
        if not value.lstrip().startswith("ISO-10303-21;"):
            raise ValueError("Exact STEP snapshot has an invalid header")
        return value


class CadMagneticBody(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    id: str
    sourceId: str
    name: str
    role: Literal["permanent_magnet", "soft_magnetic"]
    position: list[float] = Field(min_length=3, max_length=3)
    rotation: list[float] = Field(min_length=3, max_length=3)
    visible: bool = True
    boundsDimensions: list[float] = Field(default_factory=lambda: [1.0, 1.0, 1.0], min_length=3, max_length=3)
    cadVolumeMm3: float | None = Field(default=None, gt=0)
    surfaceVertices: list[list[float]] = Field(default_factory=list, max_length=250_000)
    surfaceTriangles: list[list[int]] = Field(default_factory=list, max_length=250_000)
    solverGeometry: CadCylinderGeometry | CadStepGeometry | None = None
    physicsVertices: list[list[float]] = Field(default_factory=list, max_length=100_000)
    tetrahedra: list[list[int]] = Field(default_factory=list, max_length=24_000)
    remanence: float = Field(default=1200.0, ge=0)
    polarity: int = 1
    magnetizationDirection: list[float] = Field(default_factory=lambda: [0.0, 0.0, 1.0], min_length=3, max_length=3)
    materialId: str = "custom-linear"
    relativePermeability: float = Field(default=1.0, ge=1)
    saturationReferenceT: float = Field(default=1.0, gt=0)
    coercivityAm: float = Field(default=0.0, ge=0)
    referenceTemperatureC: float = 20.0
    sourceName: str = ""
    sourceUrl: str = ""
    notes: str = ""

    @model_validator(mode="after")
    def validate_meshes(self):
        def validate_vertices(vertices: list[list[float]], label: str):
            if any(len(vertex) != 3 for vertex in vertices):
                raise ValueError(f"Every {label} vertex must contain exactly three coordinates")

        def validate_indices(elements: list[list[int]], size: int, count: int, label: str):
            if any(len(element) != size for element in elements):
                raise ValueError(f"Every {label} must contain exactly {size} vertex indices")
            if any(index < 0 or index >= count for element in elements for index in element):
                raise ValueError(f"A {label} references a missing vertex")

        validate_vertices(self.surfaceVertices, "surface")
        validate_indices(self.surfaceTriangles, 3, len(self.surfaceVertices), "surface triangle")
        validate_vertices(self.physicsVertices, "physics")
        validate_indices(self.tetrahedra, 4, len(self.physicsVertices), "tetrahedron")
        if self.role == "permanent_magnet":
            if len(self.surfaceVertices) < 4 or len(self.surfaceTriangles) < 4:
                raise ValueError("A CAD permanent magnet requires a closed triangular surface mesh")
            direction = np.asarray(self.magnetizationDirection, dtype=float)
            if not np.isfinite(direction).all() or np.linalg.norm(direction) <= 1e-12:
                raise ValueError("CAD magnetization direction must be a finite non-zero vector")
        elif len(self.physicsVertices) < 4 or not self.tetrahedra:
            raise ValueError("A CAD soft-magnetic body requires a tetrahedral physics mesh")
        if any(dimension <= 0 for dimension in self.boundsDimensions):
            raise ValueError("CAD body bounds must be positive")
        return self


class MotionLoadRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    target_id: str = Field(min_length=1)
    pivot_mm: list[float] | None = Field(default=None, min_length=3, max_length=3)
    axis: list[float] = Field(min_length=3, max_length=3)

    @field_validator("axis")
    @classmethod
    def usable_axis(cls, axis):
        length = np.linalg.norm(axis)
        if not np.isfinite(length) or length < 1e-12:
            raise ValueError("A nonzero finite world-space torque axis is required")
        return axis


class SimulationRequest(BaseModel):
    magnets: list[Magnet]
    soft_bodies: list[SoftMagneticBody] = Field(default_factory=list)
    cad_bodies: list[CadMagneticBody] = Field(default_factory=list, max_length=64)
    sensors: list[Sensor] = Field(default_factory=list)
    plane: Literal["xy", "xz", "yz"] = "xy"
    plane_offset: float = 0.0
    span: float = 24.0
    resolution: int = Field(default=13, ge=7, le=25)
    vector_plane: bool = True
    field_lines: bool = True
    material_quality: Literal["preview", "refined"] = "preview"
    motion_load: MotionLoadRequest | None = None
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
_frontend_port = int(os.environ.get("FLUXLAB_FRONTEND_PORT", "3000"))
if not 1 <= _frontend_port <= 65535:
    raise ValueError("FLUXLAB_FRONTEND_PORT must be a valid local TCP port")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[f"http://127.0.0.1:{_frontend_port}", f"http://localhost:{_frontend_port}"],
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


def build_cad_permanent_sources(models: list[CadMagneticBody]):
    sources = []
    for item in models:
        if not item.visible or item.role != "permanent_magnet":
            continue
        direction = np.asarray(item.magnetizationDirection, dtype=float)
        direction /= np.linalg.norm(direction)
        polarization = direction * (item.polarity * item.remanence / 1000.0)
        source = magpy.magnet.TriangularMesh(
            position=np.asarray(item.position, dtype=float) / 1000.0,
            orientation=Rotation.from_euler("xyz", item.rotation, degrees=True),
            vertices=np.asarray(item.surfaceVertices, dtype=float) / 1000.0,
            faces=np.asarray(item.surfaceTriangles, dtype=int),
            polarization=polarization,
            reorient_faces=True,
            check_open="raise",
            check_disconnected="raise",
            check_selfintersecting="warn",
        )
        source.style.label = item.name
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


def field_line_seed_points(magnets: list[Magnet], cad_bodies: list[CadMagneticBody] | None = None) -> np.ndarray:
    descriptors: list[tuple[np.ndarray, Rotation, np.ndarray, float, float]] = []
    for magnet in (magnet for magnet in magnets if magnet.visible):
        radius = (magnet.dimensions[0] if magnet.shape == "cylinder" else max(magnet.dimensions[:2])) * 0.7
        height = magnet.dimensions[-1] * 0.6
        descriptors.append((
            np.asarray(magnet.position, dtype=float),
            Rotation.from_euler("xyz", magnet.rotation, degrees=True),
            np.asarray([0.0, 0.0, 1.0]),
            radius,
            height,
        ))
    for body in (body for body in (cad_bodies or []) if body.visible and body.role == "permanent_magnet"):
        axis = np.asarray(body.magnetizationDirection, dtype=float)
        axis /= np.linalg.norm(axis)
        dimensions = np.asarray(body.boundsDimensions, dtype=float)
        rotation = Rotation.from_euler("xyz", body.rotation, degrees=True)
        vertices = np.asarray(body.surfaceVertices, dtype=float)
        local_center = (vertices.min(axis=0) + vertices.max(axis=0)) / 2
        descriptors.append((
            np.asarray(body.position, dtype=float) + rotation.apply(local_center),
            rotation,
            axis,
            float(max(dimensions) * 0.55),
            float(max(dimensions) * 0.55),
        ))
    descriptors = descriptors[:5]
    if not descriptors:
        return np.empty((0, 3), dtype=float)

    seed_budget = min(24, 8 * len(descriptors))
    seeds_per_magnet, extra_seeds = divmod(seed_budget, len(descriptors))
    seeds = []
    for index, (position, rotation, axis, radius, height) in enumerate(descriptors):
        seed_count = seeds_per_magnet + (1 if index < extra_seeds else 0)
        reference = np.asarray([1.0, 0.0, 0.0]) if abs(axis[0]) < 0.85 else np.asarray([0.0, 1.0, 0.0])
        basis_a = np.cross(axis, reference)
        basis_a /= np.linalg.norm(basis_a)
        basis_b = np.cross(axis, basis_a)
        for angle in np.linspace(0, 2 * pi, seed_count, endpoint=False):
            local = axis * height + radius * (basis_a * cos(angle) + basis_b * sin(angle))
            seeds.append(position + rotation.apply(local))
    return np.asarray(seeds, dtype=float)


class SimulationCancelled(RuntimeError):
    """Raised when a request no longer represents the current client state."""


def trace_lines(
    sources,
    magnets: list[Magnet],
    span: float,
    should_cancel: Callable[[], bool] | None = None,
    cad_bodies: list[CadMagneticBody] | None = None,
):
    if not sources:
        return []

    seed_array = field_line_seed_points(magnets, cad_bodies)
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
        "cad_import": "step",
        "cad_import_runtime": "on_demand",
        "nonlinear_cpu": nonlinear_enabled(),
        "nonlinear_engine": os.environ.get("FLUXLAB_FEM_ENGINE", "symbolic") if nonlinear_enabled() else None,
        "nonlinear_optimizations": os.environ.get("FLUXLAB_FEM_OPTIMIZATIONS", "reference") if nonlinear_enabled() else None,
        "workspace_id": sha256(str(Path(__file__).resolve().parents[1]).lower().encode()).hexdigest(),
    }


@app.get("/api/material-solver/progress")
def material_solver_progress():
    return {"enabled": nonlinear_enabled(), "progress": cpu_worker.last_progress if nonlinear_enabled() else None}


@app.post("/api/cad/import")
async def import_cad(file: UploadFile = File(...)):
    file_name = file.filename or "assembly.step"
    content = file.file.read(MAX_CAD_UPLOAD_BYTES + 1)
    try:
        return await asyncio.get_running_loop().run_in_executor(
            _cad_import_executor(),
            _import_step_in_worker,
            file_name,
            content,
        )
    except Exception as error:
        detail = str(error) or error.__class__.__name__
        status = 503 if isinstance(error, OSError) else 400
        raise HTTPException(status_code=status, detail=detail) from error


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
    uses_cpu = nonlinear_enabled() and (
        any(body.visible for body in request.soft_bodies)
        or any(body.visible and body.role == "soft_magnetic" for body in request.cad_bodies)
    )
    if uses_cpu:
        # FL-FEM-STATE-LIFETIME-001: RPC calls are individually serialized, but
        # another tab must not evict a solved state between line-tracing calls.
        while not cpu_worker.scene_lock.acquire(timeout=.1):
            require_current()
        try:
            require_current()
            return _simulate_scene(request, context, total_started, should_cancel, require_current)
        except MaterialSolveCancelled as error:
            raise HTTPException(status_code=409, detail="obsolete_simulation_request") from error
        except NonlinearWorkerError as error:
            raise HTTPException(status_code=422, detail=f"CPU steel solve failed; previous result retained: {error}") from error
        finally:
            cpu_worker.scene_lock.release()
    return _simulate_scene(request, context, total_started, should_cancel, require_current)


def _simulate_scene(request, context, total_started, should_cancel, require_current):
    stage_started = perf_counter()
    permanent_sources = [
        *build_sources(request.magnets),
        *build_cad_permanent_sources(request.cad_bodies),
    ]
    build_sources_ms = (perf_counter() - stage_started) * 1000
    stage_started = perf_counter()
    soft_payload = [body.model_dump() for body in request.soft_bodies]
    soft_payload.extend({
        "id": body.id,
        "name": body.name,
        "shape": "cad",
        "position": body.position,
        "rotation": body.rotation,
        "dimensions": body.boundsDimensions,
        "cadVolumeMm3": body.cadVolumeMm3,
        "materialId": body.materialId,
        "relativePermeability": body.relativePermeability,
        "saturationReferenceT": body.saturationReferenceT,
        "coercivityAm": body.coercivityAm,
        "referenceTemperatureC": body.referenceTemperatureC,
        "sourceName": body.sourceName,
        "sourceUrl": body.sourceUrl,
        "notes": body.notes,
        "visible": body.visible,
        "source_id": body.sourceId,
        "physics_mesh": {
            "vertices": body.physicsVertices,
            "tetrahedra": body.tetrahedra,
        },
    } for body in request.cad_bodies if body.role == "soft_magnetic")
    active_soft = [body for body in soft_payload if body["visible"]]
    use_cpu_fem = nonlinear_enabled() and bool(active_soft)
    if request.motion_load:
        try:
            target_index(request.model_dump())
            if active_soft and not use_cpu_fem:
                raise ValueError("Magnet/steel torque requires the nonlinear CPU simulator (start-cpu-simulator.ps1); the linear preview is not force-qualified.")
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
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
        "cad_magnets": [
            {
                # sourceId is a label, not a content identity. Fusion exports
                # reuse e.g. "fusion-body-7" after changing a magnet's size.
                "geometry_hash": material_scene_key({
                    "vertices": body.surfaceVertices,
                    "triangles": body.surfaceTriangles,
                }),
                "position": body.position,
                "rotation": body.rotation,
                "remanence": body.remanence,
                "polarity": body.polarity,
                "magnetization_direction": body.magnetizationDirection,
            }
            for body in request.cad_bodies
            if body.visible and body.role == "permanent_magnet"
        ],
        "soft_bodies": [
            {
                "position": body["position"],
                "rotation": body["rotation"],
                "dimensions": body["dimensions"],
                "relativePermeability": body["relativePermeability"],
                **({
                    "geometry_hash": material_scene_key(body["physics_mesh"]),
                } if body.get("shape") == "cad" else {}),
            }
            for body in active_soft
        ],
        "quality": request.material_quality if active_soft else "permanent_only",
    }
    if use_cpu_fem:
        material_payload["solver"] = "direct_constitutive_cpu_fem_v1"
        # Unlike the old tetrahedral MoM solver, FEM uses the closed surface.
        # Include both geometry and the nonlinear-law identity in line keys.
        material_payload["fem_soft"] = [{
            "surface": material_scene_key({"vertices": body.surfaceVertices, "faces": body.surfaceTriangles}),
            "material_id": body.materialId,
            "solver_geometry": material_scene_key(body.solverGeometry.model_dump()) if body.solverGeometry is not None else None,
        } for body in request.cad_bodies if body.visible and body.role == "soft_magnetic"]
        material_payload["fem_permanent_geometry"] = [material_scene_key(body.solverGeometry.model_dump()) if body.solverGeometry is not None else None
            for body in request.cad_bodies if body.visible and body.role == "permanent_magnet"]
        material_payload["native_materials"] = [body.materialId for body in request.soft_bodies if body.visible]
    cache_key = material_scene_key(material_payload)
    cache_policy = "transient" if context.purpose in {"motion", "validation"} else "persistent"
    try:
        material_solution = solve_cpu_materials(request.model_dump(), should_cancel=should_cancel) if use_cpu_fem else solve_soft_materials(
            permanent_sources,
            soft_payload,
            request.material_quality,
            cache_key,
            cache_policy=cache_policy,
            should_cancel=should_cancel,
        )
    except MaterialSolveCancelled as error:
        raise HTTPException(status_code=409, detail="obsolete_simulation_request") from error
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except NonlinearWorkerError as error:
        raise HTTPException(status_code=422, detail=f"CPU steel solve failed; previous result retained: {error}") from error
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
            "solver_fingerprint": material_solution.solver.get("fingerprint"),
            "seeds": field_line_seed_points(request.magnets, request.cad_bodies).tolist(),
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
                lines = trace_lines(sources, request.magnets, request.span, should_cancel, request.cad_bodies)
            except SimulationCancelled as error:
                raise HTTPException(status_code=409, detail="obsolete_simulation_request") from error
            if cache_policy == "persistent" and not should_cancel():
                put_field_lines(line_key, lines)
    field_lines_ms = (perf_counter() - stage_started) * 1000
    load = None
    if request.motion_load:
        require_current()
        try:
            load = material_solution.motion_load if use_cpu_fem else permanent_load(
                request.model_dump(), permanent_sources[:sum(m.visible for m in request.magnets)])
            if load is None:
                raise ValueError("Physics worker did not provide the requested motion load")
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        require_current()
    total_ms = (perf_counter() - total_started) * 1000

    return {
        **({"motion_load": load} if load is not None else {}),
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
