from __future__ import annotations

from math import cos, pi, sin
from typing import Literal

import magpylib as magpy
import numpy as np
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from scipy.spatial.transform import Rotation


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


class SimulationRequest(BaseModel):
    magnets: list[Magnet]
    sensors: list[Sensor] = Field(default_factory=list)
    plane: Literal["xy", "xz", "yz"] = "xy"
    plane_offset: float = 0.0
    span: float = 24.0
    resolution: int = Field(default=13, ge=7, le=25)
    field_lines: bool = True


app = FastAPI(title="FluxLab Magpylib API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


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


def trace_lines(sources, magnets: list[Magnet], span: float):
    if not sources:
        return []
    seeds = []
    for magnet in [m for m in magnets if m.visible][:5]:
        radius = (magnet.dimensions[0] if magnet.shape == "cylinder" else max(magnet.dimensions[:2])) * 0.7
        rot = Rotation.from_euler("xyz", magnet.rotation, degrees=True)
        for angle in np.linspace(0, 2 * pi, 8, endpoint=False):
            local = np.array([radius * cos(angle), radius * sin(angle), magnet.dimensions[-1] * 0.6])
            seeds.append(np.asarray(magnet.position) + rot.apply(local))

    bound = max(20.0, span * 1.15)
    step = max(0.22, span / 75)
    seed_array = np.asarray(seeds[:24], dtype=float)
    direction_paths = []
    for direction in (-1.0, 1.0):
        points = seed_array.copy()
        paths = [[point.tolist()] for point in points]
        active = np.ones(len(points), dtype=bool)
        for _ in range(90):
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
    return {"status": "ok", "engine": "magpylib", "version": magpy.__version__}


@app.post("/api/simulate")
def simulate(request: SimulationRequest):
    sources = build_sources(request.magnets)
    sensor_fields = {}
    if request.sensors:
        sensor_positions = np.asarray([
            np.asarray(sensor.position, dtype=float)
            + Rotation.from_euler("xyz", sensor.rotation, degrees=True).apply(sensor.sensing_offset)
            for sensor in request.sensors
        ], dtype=float)
        global_fields = sample_field(sources, sensor_positions)
        for sensor, sensor_position, sensor_global in zip(request.sensors, sensor_positions, global_fields, strict=True):
            sensor_rotation = Rotation.from_euler("xyz", sensor.rotation, degrees=True)
            sensor_local = sensor_rotation.inv().apply(sensor_global)
            sensor_fields[sensor.id] = {
                "local": sensor_local.tolist(),
                "global": sensor_global.tolist(),
                "sample_position": sensor_position.tolist(),
            }

    points = plane_points(request.plane, request.plane_offset, request.span, request.resolution)
    vectors = sample_field(sources, points)
    magnitudes = np.linalg.norm(vectors, axis=1)

    return {
        "sensor_fields": sensor_fields,
        "plane": {
            "points": points.tolist(),
            "vectors": vectors.tolist(),
            "magnitudes": magnitudes.tolist(),
        },
        "lines": trace_lines(sources, request.magnets, request.span) if request.field_lines else [],
        "engine": f"Magpylib {magpy.__version__}",
    }
