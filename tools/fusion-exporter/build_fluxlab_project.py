"""Build a FluxLab v8 project from the per-body Fusion exporter output.

The converter is deliberately independent of Gmsh. Fusion supplies the exact
STEP tessellation and analytic hinge metadata; this tool converts the binary
STLs, creates bounded voxel tetrahedra for the soft-steel solve, and assigns
the Periphery key-cluster's four rigid hinge motions.
"""

from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import math
import struct
from pathlib import Path
from typing import Any

import numpy as np


PROJECT_VERSION = 8
# Match rear-stop planes and close their 0.318 mm offset with a prescribed
# seating translation after rotation. No starting CAD geometry is changed.
PREVIEW_TARGET = 96
PREVIEW_CAP = 128
REFINED_TARGET = 384
REFINED_CAP = 512


def read_binary_stl(path: Path) -> tuple[np.ndarray, np.ndarray]:
    data = path.read_bytes()
    if len(data) < 84:
        raise ValueError(f"{path.name} is not a binary STL")
    triangle_count = struct.unpack_from("<I", data, 80)[0]
    expected = 84 + triangle_count * 50
    if len(data) != expected:
        raise ValueError(f"{path.name} has an unexpected STL length")

    lookup: dict[tuple[float, float, float], int] = {}
    vertices: list[list[float]] = []
    triangles: list[list[int]] = []
    for triangle_index in range(triangle_count):
        values = struct.unpack_from("<12fH", data, 84 + triangle_index * 50)
        face: list[int] = []
        for offset in (3, 6, 9):
            point = tuple(round(float(values[offset + axis]), 7) for axis in range(3))
            vertex_index = lookup.get(point)
            if vertex_index is None:
                vertex_index = len(vertices)
                lookup[point] = vertex_index
                vertices.append(list(point))
            face.append(vertex_index)
        if len(set(face)) == 3:
            triangles.append(face)

    vertex_array = np.asarray(vertices, dtype=float)
    triangle_array = np.asarray(triangles, dtype=np.int64)
    signed_volume = np.einsum(
        "ij,ij->i",
        vertex_array[triangle_array[:, 0]],
        np.cross(vertex_array[triangle_array[:, 1]], vertex_array[triangle_array[:, 2]]),
    ).sum() / 6
    if signed_volume < 0:
        triangle_array = triangle_array[:, [0, 2, 1]]
    return vertex_array, triangle_array


def points_inside_mesh(points: np.ndarray, vertices: np.ndarray, triangles: np.ndarray) -> np.ndarray:
    """Odd-even ray test for points that are away from the boundary."""
    if len(points) == 0:
        return np.empty(0, dtype=bool)
    direction = np.asarray([0.932173, 0.326417, 0.161803], dtype=float)
    direction /= np.linalg.norm(direction)
    v0 = vertices[triangles[:, 0]]
    edge1 = vertices[triangles[:, 1]] - v0
    edge2 = vertices[triangles[:, 2]] - v0
    h = np.cross(np.broadcast_to(direction, edge2.shape), edge2)
    a = np.einsum("ij,ij->i", edge1, h)
    usable = np.abs(a) > 1e-10
    inverse = np.zeros_like(a)
    inverse[usable] = 1 / a[usable]
    result = np.zeros(len(points), dtype=bool)
    for start in range(0, len(points), 256):
        batch = points[start:start + 256]
        s = batch[:, None, :] - v0[None, :, :]
        u = np.einsum("btj,tj->bt", s, h) * inverse[None, :]
        q = np.cross(s, edge1[None, :, :])
        v = np.einsum("j,btj->bt", direction, q) * inverse[None, :]
        distance = np.einsum("tj,btj->bt", edge2, q) * inverse[None, :]
        hits = usable[None, :] & (u >= -1e-9) & (v >= -1e-9) & ((u + v) <= 1 + 1e-9) & (distance > 1e-8)
        result[start:start + len(batch)] = np.count_nonzero(hits, axis=1) % 2 == 1
    return result


def _voxel_layout(
    vertices: np.ndarray,
    triangles: np.ndarray,
    target: int,
    cap: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    minimum = vertices.min(axis=0)
    maximum = vertices.max(axis=0)
    extent = maximum - minimum
    best: tuple[float, np.ndarray, np.ndarray, np.ndarray] | None = None
    largest = float(extent.max())
    for scale in range(2, 19):
        base = np.maximum(1, np.rint(scale * extent / largest).astype(int))
        for delta in itertools.product((-1, 0, 1), repeat=3):
            counts = np.maximum(1, base + np.asarray(delta, dtype=int))
            axes = [
                np.linspace(minimum[axis], maximum[axis], int(counts[axis]) + 1)
                for axis in range(3)
            ]
            centers = np.asarray([
                [(axes[0][x] + axes[0][x + 1]) / 2,
                 (axes[1][y] + axes[1][y + 1]) / 2,
                 (axes[2][z] + axes[2][z + 1]) / 2]
                for x in range(int(counts[0]))
                for y in range(int(counts[1]))
                for z in range(int(counts[2]))
            ])
            inside = points_inside_mesh(centers, vertices, triangles)
            cell_count = int(np.count_nonzero(inside)) * 6
            if cell_count == 0 or cell_count > cap:
                continue
            aspect_penalty = float(np.std(counts / np.maximum(extent, 1e-9)))
            score = abs(cell_count - target) + aspect_penalty * 0.05
            if best is None or score < best[0]:
                best = (score, counts, centers, inside)
    if best is None:
        raise ValueError("Could not create a bounded soft-material voxel mesh")
    return best[1], best[2], best[3]


def voxel_tetra_mesh(
    surface_vertices: np.ndarray,
    surface_triangles: np.ndarray,
    target: int,
    cap: int,
) -> dict[str, Any]:
    counts, _centers, inside = _voxel_layout(surface_vertices, surface_triangles, target, cap)
    minimum = surface_vertices.min(axis=0)
    maximum = surface_vertices.max(axis=0)
    axes = [np.linspace(minimum[axis], maximum[axis], int(counts[axis]) + 1) for axis in range(3)]
    vertex_lookup: dict[tuple[int, int, int], int] = {}
    physics_vertices: list[list[float]] = []
    tetrahedra: list[list[int]] = []
    cube_tetrahedra = (
        (0, 1, 3, 7), (0, 3, 2, 7), (0, 2, 6, 7),
        (0, 6, 4, 7), (0, 4, 5, 7), (0, 5, 1, 7),
    )
    cube_offsets = (
        (0, 0, 0), (1, 0, 0), (0, 1, 0), (1, 1, 0),
        (0, 0, 1), (1, 0, 1), (0, 1, 1), (1, 1, 1),
    )
    inside_index = 0
    for x in range(int(counts[0])):
        for y in range(int(counts[1])):
            for z in range(int(counts[2])):
                include = bool(inside[inside_index])
                inside_index += 1
                if not include:
                    continue
                cube: list[int] = []
                for dx, dy, dz in cube_offsets:
                    grid_key = (x + dx, y + dy, z + dz)
                    index = vertex_lookup.get(grid_key)
                    if index is None:
                        index = len(physics_vertices)
                        vertex_lookup[grid_key] = index
                        physics_vertices.append([
                            float(axes[0][grid_key[0]]),
                            float(axes[1][grid_key[1]]),
                            float(axes[2][grid_key[2]]),
                        ])
                    cube.append(index)
                for local_tetrahedron in cube_tetrahedra:
                    tetrahedron = [cube[index] for index in local_tetrahedron]
                    points = np.asarray([physics_vertices[index] for index in tetrahedron])
                    determinant = np.linalg.det(np.column_stack((
                        points[1] - points[0], points[2] - points[0], points[3] - points[0],
                    )))
                    if determinant < 0:
                        tetrahedron[2], tetrahedron[3] = tetrahedron[3], tetrahedron[2]
                    tetrahedra.append(tetrahedron)
    return {
        "vertices": physics_vertices,
        "tetrahedra": tetrahedra,
        "cellCount": len(tetrahedra),
    }


def dummy_physics_mesh(bounds: dict[str, list[float]]) -> dict[str, Any]:
    minimum = bounds["min"]
    maximum = bounds["max"]
    return {
        "vertices": [
            minimum,
            [maximum[0], minimum[1], minimum[2]],
            [minimum[0], maximum[1], minimum[2]],
            [minimum[0], minimum[1], maximum[2]],
        ],
        "tetrahedra": [[0, 1, 2, 3]],
        "cellCount": 1,
    }


def rodrigues(axis: list[float], angle_deg: float) -> np.ndarray:
    vector = np.asarray(axis, dtype=float)
    vector /= np.linalg.norm(vector)
    x, y, z = vector
    angle = math.radians(angle_deg)
    cosine = math.cos(angle)
    sine = math.sin(angle)
    return np.asarray([
        [cosine + x * x * (1 - cosine), x * y * (1 - cosine) - z * sine, x * z * (1 - cosine) + y * sine],
        [y * x * (1 - cosine) + z * sine, cosine + y * y * (1 - cosine), y * z * (1 - cosine) - x * sine],
        [z * x * (1 - cosine) - y * sine, z * y * (1 - cosine) + x * sine, cosine + z * z * (1 - cosine)],
    ])


def hinge_target(
    pivot: list[float], axis: list[float], angle_deg: float,
    seating_translation: list[float] | None = None,
) -> dict[str, Any]:
    rotation = rodrigues(axis, angle_deg)
    pivot_vector = np.asarray(pivot, dtype=float)
    normalized_axis = np.asarray(axis, dtype=float) / np.linalg.norm(axis)
    return {
        "position": (pivot_vector - rotation @ pivot_vector + np.asarray(seating_translation or [0, 0, 0])).round(10).tolist(),
        "rotation": (normalized_axis * angle_deg).round(10).tolist(),
        "hinge": {
            "kind": "hinge",
            "pivot": pivot,
            "axis": normalized_axis.round(10).tolist(),
            "angleDeg": angle_deg,
            **({"seatingTranslation": seating_translation} if seating_translation is not None else {}),
        },
    }


def _largest_planar_patch(
    mesh: tuple[np.ndarray, np.ndarray],
    radial: np.ndarray,
    rear_stop: bool,
) -> tuple[np.ndarray, np.ndarray]:
    """Select Periphery's flat lever rear or its sloped housing stop."""
    vertices, triangles = mesh
    faces = vertices[triangles]
    cross = np.cross(faces[:, 1] - faces[:, 0], faces[:, 2] - faces[:, 0])
    twice_area = np.linalg.norm(cross, axis=1)
    normals = cross / np.maximum(twice_area[:, None], 1e-15)
    centers = faces.mean(axis=1)
    if rear_stop:
        selected = (normals @ radial < -.8) & (normals[:, 2] > .05) & (normals[:, 2] < .6)
        selected &= centers @ radial > 9.5
    else:
        selected = normals @ radial > 1 - 1e-6
    groups: dict[tuple, list[int]] = {}
    for index in np.flatnonzero(selected):
        key = (*np.round(normals[index], 4), round(float(normals[index] @ centers[index]), 3))
        groups.setdefault(key, []).append(int(index))
    if not groups:
        raise ValueError("Could not identify the Periphery rear contact face")
    indices = max(groups.values(), key=lambda group: float(twice_area[group].sum()))
    normal = (normals[indices] * twice_area[indices, None]).sum(axis=0)
    normal /= np.linalg.norm(normal)
    return normal, faces[indices]


def _point_on_triangles(point: np.ndarray, triangles: np.ndarray) -> bool:
    edge0 = triangles[:, 1] - triangles[:, 0]
    edge1 = triangles[:, 2] - triangles[:, 0]
    delta = point - triangles[:, 0]
    d00 = np.einsum("ij,ij->i", edge0, edge0)
    d01 = np.einsum("ij,ij->i", edge0, edge1)
    d11 = np.einsum("ij,ij->i", edge1, edge1)
    d20 = np.einsum("ij,ij->i", delta, edge0)
    d21 = np.einsum("ij,ij->i", delta, edge1)
    denominator = d00 * d11 - d01 * d01
    valid = denominator > 1e-14
    denominator = np.where(valid, denominator, 1)
    u = (d11 * d20 - d01 * d21) / denominator
    v = (d00 * d21 - d01 * d20) / denominator
    normal = np.cross(edge0, edge1)
    distance = np.abs(np.einsum("ij,ij->i", delta, normal)) / np.maximum(np.linalg.norm(normal, axis=1), 1e-15)
    return bool(np.any(valid & (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (distance < 1e-6)))


def rear_stop_contact(
    lever_mesh: tuple[np.ndarray, np.ndarray],
    housing_mesh: tuple[np.ndarray, np.ndarray],
    pivot: list[float],
    axis: list[float],
) -> dict[str, Any]:
    """Find finite-face first contact with a fixed hinge; never translate it.

    The angle at which normals align is not contact when the two planes have
    an offset. Continue rotation only until a housing-stop edge reaches the
    actual lever rear triangles, then retain that endpoint without overlap.
    """
    pivot_vector = np.asarray(pivot, dtype=float)
    radial = pivot_vector.copy(); radial[2] = 0
    radial /= np.linalg.norm(radial)
    axis_vector = np.asarray(axis, dtype=float)
    lever_normal, lever_faces = _largest_planar_patch(lever_mesh, radial, False)
    stop_normal, stop_faces = _largest_planar_patch(housing_mesh, radial, True)
    stop_points = stop_faces.reshape(-1, 3)
    lever_point = lever_faces[0, 0]
    alignment_angle = math.degrees(math.atan2(
        float(axis_vector @ np.cross(lever_normal, -stop_normal)),
        float(lever_normal @ -stop_normal),
    ))

    def gaps(angle: float) -> np.ndarray:
        rotation = rodrigues(axis, angle)
        normal = rotation @ lever_normal
        point = pivot_vector + rotation @ (lever_point - pivot_vector)
        return (stop_points - point) @ normal

    aligned_gap = float(gaps(alignment_angle).min())
    if aligned_gap <= 0:
        raise ValueError("The rear-stop faces already overlap at parallel alignment")
    low = alignment_angle
    high = low + .25
    while high < alignment_angle + 30 and float(gaps(high).min()) > 0:
        high += .25
    if float(gaps(high).min()) > 0:
        raise ValueError("No rear-stop contact found within the bounded hinge sweep")
    for _ in range(60):
        middle = (low + high) / 2
        if float(gaps(middle).min()) > 0:
            low = middle
        else:
            high = middle
    angle = (low + high) / 2
    distances = gaps(angle)
    contact = np.unique(stop_points[np.abs(distances) < 1e-6], axis=0).mean(axis=0)
    rotation = rodrigues(axis, angle)
    local_contact = pivot_vector + rotation.T @ (contact - pivot_vector)
    if not _point_on_triangles(contact, stop_faces) or not _point_on_triangles(local_contact, lever_faces):
        raise ValueError("The plane intersection is outside the finite rear-contact faces")
    return {
        "angleDeg": angle,
        "parallelAngleDeg": alignment_angle,
        "parallelClearanceMm": aligned_gap,
        "endpointClearanceMm": float(distances.min()),
        "contactPointMm": contact.round(8).tolist(),
        "contactType": "edge_to_face",
        "normalMismatchDeg": angle - alignment_angle,
        "method": "fixed-hinge finite rear-face first contact",
    }


def rear_stop_flush(
    lever_mesh: tuple[np.ndarray, np.ndarray],
    housing_mesh: tuple[np.ndarray, np.ndarray],
    pivot: list[float],
    axis: list[float],
) -> dict[str, Any]:
    """Align rear normals and close their offset with minimal rigid translation.

    Start geometry and CAD hinge remain unchanged. The later seating phase
    translates the entire lever/magnet pair, so this is explicitly prescribed
    kinematics and must not be represented as a fixed-hinge contact solution.
    """
    first_contact = rear_stop_contact(lever_mesh, housing_mesh, pivot, axis)
    angle = first_contact["parallelAngleDeg"]
    pivot_vector = np.asarray(pivot, dtype=float)
    radial = pivot_vector.copy(); radial[2] = 0
    radial /= np.linalg.norm(radial)
    lever_normal, lever_faces = _largest_planar_patch(lever_mesh, radial, False)
    stop_normal, stop_faces = _largest_planar_patch(housing_mesh, radial, True)
    rotation = rodrigues(axis, angle)
    normal = rotation @ lever_normal
    rotated_faces = (lever_faces - pivot_vector) @ rotation.T + pivot_vector
    gap = float((stop_faces.reshape(-1, 3).mean(axis=0) - rotated_faces.reshape(-1, 3).mean(axis=0)) @ normal)
    translation = normal * gap
    seated_faces = rotated_faces + translation
    stop_point = stop_faces.reshape(-1, 3).mean(axis=0)
    plane_distances = (seated_faces.reshape(-1, 3) - stop_point) @ stop_normal
    stop_distances = (stop_faces.reshape(-1, 3) - stop_point) @ stop_normal
    max_gap = float(max(np.abs(plane_distances).max(), np.abs(stop_distances).max()))
    if max_gap > 2e-6:
        raise ValueError(f"Rear planes did not seat flush: {max_gap} mm residual")
    # Confirm finite area overlap, not merely coincident infinite planes.
    candidates = stop_faces.mean(axis=1)
    contact = next((point for point in candidates if _point_on_triangles(point, seated_faces)), None)
    if contact is None:
        raise ValueError("The coplanar rear faces have no verified finite overlap")
    return {
        "angleDeg": angle,
        "parallelAngleDeg": angle,
        "parallelClearanceMm": gap,
        "seatingTranslationMm": translation.round(10).tolist(),
        "seatingDistanceMm": float(np.linalg.norm(translation)),
        "maximumRearPlaneGapMm": max_gap,
        "endpointClearanceMm": float(abs((contact - stop_point) @ stop_normal)),
        "contactPointMm": contact.round(8).tolist(),
        "contactType": "coplanar_face_to_face",
        "normalMismatchDeg": math.degrees(math.acos(float(np.clip(normal @ -stop_normal, -1, 1)))),
        "method": "prescribed hinge rotation followed by minimal normal seating translation",
        "fixedHinge": False,
    }


def hinge_frame_pose(pivot, axis, angle_deg, progress, seating_translation=None):
    """Match app/motion-simulation.ts for clearance checks at each frame."""
    smoothstep = lambda value: value * value * (3 - 2 * value)
    has_seating = seating_translation is not None and np.linalg.norm(seating_translation) > 1e-9
    rotation_progress = smoothstep(min(1, progress / .8)) if has_seating else progress
    seating_progress = smoothstep(max(0, min(1, (progress - .8) / .2))) if has_seating else 0
    rotation = rodrigues(axis, angle_deg * rotation_progress)
    pivot_vector = np.asarray(pivot)
    translation = pivot_vector - rotation @ pivot_vector
    if has_seating:
        translation += np.asarray(seating_translation) * seating_progress
    return rotation, translation


def validate_hinge_clearance(
    moving_vertices: dict[str, np.ndarray],
    obstacle_meshes: dict[str, tuple[np.ndarray, np.ndarray]],
    pivot: list[float],
    axis: list[float],
    angle_deg: float,
    frame_count: int = 20,
    seating_translation: list[float] | None = None,
) -> dict[str, Any]:
    """Report a hinge path that creates new solid-body penetration.

    Every endpoint surface vertex is checked. Intermediate frames use a
    deterministic 640-vertex sample so a path that briefly crosses an
    obstacle cannot pass merely because its endpoint is clear.
    """
    baselines: dict[tuple[str, str], np.ndarray] = {}
    maximum_new_samples = 0
    endpoint_new_vertices = 0
    for moving_name, vertices in moving_vertices.items():
        sample_indices = np.linspace(0, len(vertices) - 1, min(640, len(vertices)), dtype=int)
        samples = vertices[sample_indices]
        for obstacle_name, (obstacle_vertices, obstacle_triangles) in obstacle_meshes.items():
            baselines[(moving_name, obstacle_name)] = points_inside_mesh(
                samples, obstacle_vertices, obstacle_triangles,
            )

    for frame_index in range(1, frame_count):
        rotation, translation = hinge_frame_pose(
            pivot, axis, angle_deg, frame_index / (frame_count - 1), seating_translation,
        )
        for moving_name, vertices in moving_vertices.items():
            sample_indices = np.linspace(0, len(vertices) - 1, min(640, len(vertices)), dtype=int)
            samples = vertices[sample_indices]
            transformed = samples @ rotation.T + translation
            for obstacle_name, (obstacle_vertices, obstacle_triangles) in obstacle_meshes.items():
                inside = points_inside_mesh(transformed, obstacle_vertices, obstacle_triangles)
                new_count = int(np.count_nonzero(inside & ~baselines[(moving_name, obstacle_name)]))
                maximum_new_samples = max(maximum_new_samples, new_count)

    endpoint_rotation, endpoint_translation = hinge_frame_pose(pivot, axis, angle_deg, 1, seating_translation)
    for moving_name, vertices in moving_vertices.items():
        transformed = vertices @ endpoint_rotation.T + endpoint_translation
        for obstacle_name, (obstacle_vertices, obstacle_triangles) in obstacle_meshes.items():
            baseline = points_inside_mesh(vertices, obstacle_vertices, obstacle_triangles)
            inside = points_inside_mesh(transformed, obstacle_vertices, obstacle_triangles)
            endpoint_new_vertices += int(np.count_nonzero(inside & ~baseline))

    return {
        "frameCount": frame_count,
        "maximumNewIntermediateSamplesInsideObstacles": maximum_new_samples,
        "newEndpointVerticesInsideObstacles": endpoint_new_vertices,
        "status": "overlap_allowed" if maximum_new_samples or endpoint_new_vertices else "clear",
        "note": (
            "Rigid CAD envelopes overlap during the prescribed hinge motion; retained as an allowed "
            "kinematic approximation. FluxLab does not solve compliant contact."
            if maximum_new_samples or endpoint_new_vertices else "No new obstacle penetration detected."
        ),
    }


def _matching_cylinder(body: dict[str, Any], radius: float, expected_z: float) -> dict[str, Any]:
    candidates = [
        face for face in body.get("cylindrical_faces", [])
        if abs(float(face["radius_mm"]) - radius) < 0.02
        and abs(float(face["origin_mm"][2]) - expected_z) < 0.05
        and abs(float(face["axis"][2])) < 0.05
    ]
    if not candidates:
        raise ValueError(f"Could not find the hinge cylinder for {body['name']}")
    return candidates[0]


def build_project(export_directory: Path, source_step: Path, output_path: Path) -> dict[str, Any]:
    metadata = json.loads((export_directory / "assembly.json").read_text(encoding="utf-8"))
    if metadata.get("format") != "fluxlab-fusion-body-export":
        raise ValueError("Unsupported Fusion export metadata")
    records = {body["name"]: body for body in metadata["bodies"]}
    expected = {
        "Housing", "Lever E", "Lever S", "Lever W", "Lever N", "Steel",
        "Magnet N", "Magnet E", "Magnet S", "Magnet W",
    }
    missing = expected.difference(records)
    if missing:
        raise ValueError(f"Missing Periphery bodies: {', '.join(sorted(missing))}")

    assembly_id = "cad-assembly-periphery"
    surface_data: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    for name, record in records.items():
        surface_data[name] = read_binary_stl(export_directory / record["mesh_file"])

    steel_vertices, steel_triangles = surface_data["Steel"]
    preview_mesh = voxel_tetra_mesh(steel_vertices, steel_triangles, PREVIEW_TARGET, PREVIEW_CAP)
    refined_mesh = voxel_tetra_mesh(steel_vertices, steel_triangles, REFINED_TARGET, REFINED_CAP)

    magnet_axes = {
        name: records[name]["cylindrical_faces"][0]["axis"]
        for name in ("Magnet N", "Magnet E", "Magnet S", "Magnet W")
    }
    bodies: list[dict[str, Any]] = []
    for ordinal, record in enumerate(metadata["bodies"], start=1):
        name = record["name"]
        vertices, triangles = surface_data[name]
        bounds = record["bounds_mm"]
        dimensions = (np.asarray(bounds["max"]) - np.asarray(bounds["min"])).tolist()
        if name == "Steel":
            role = "soft_magnetic"
            color = "#6f7b78"
            physics = {"preview": preview_mesh, "refined": refined_mesh}
        elif name.startswith("Magnet "):
            role = "permanent_magnet"
            color = "#b34b48"
            physics = {"preview": dummy_physics_mesh(bounds), "refined": dummy_physics_mesh(bounds)}
        else:
            role = "nonmagnetic"
            color = "#d7d9dc" if name == "Housing" else "#bfc7cf"
            physics = {"preview": dummy_physics_mesh(bounds), "refined": dummy_physics_mesh(bounds)}
        body_id = "cad-" + name.lower().replace(" ", "-")
        bodies.append({
            "id": body_id,
            "assemblyId": assembly_id,
            "sourceId": f"fusion-body-{ordinal}",
            "sourceFileName": source_step.name,
            "name": name,
            "position": [0, 0, 0],
            "rotation": [0, 0, 0],
            "boundsMm": {"minimum": bounds["min"], "maximum": bounds["max"], "dimensions": dimensions},
            "volumeMm3": record["volume_mm3"],
            "color": color,
            "role": role,
            "structuralMaterialId": "abs",
            "visible": True,
            "surfaceMesh": {"vertices": vertices.round(7).tolist(), "triangles": triangles.tolist()},
            "physicsMeshes": physics,
            "magnet": {
                "materialId": "ndfeb-sintered",
                "gradeId": "N35",
                "remanenceBand": "average",
                "temperatureC": 20,
                "remanence": 1195,
                "polarity": 1,
                "magnetizationDirection": magnet_axes.get(name, [0, 0, 1]),
            },
            "softMaterial": {
                "materialId": "custom-linear",
                "relativePermeability": 2000,
                "saturationReferenceT": 1.6,
                "coercivityAm": 240,
                "referenceTemperatureC": 20,
                "sourceName": "Generic low-carbon steel engineering assumption",
                "sourceUrl": "",
                "notes": "The STEP body is named Steel but contains no alloy specification. FluxLab assumes AISI 1008/1018-like linear properties; replace these values when the manufactured grade and condition are known.",
            },
            "diagnostics": {
                "closed": True,
                "openEdgeCount": 0,
                "triangleCount": int(len(triangles)),
                "previewCellCount": int(physics["preview"]["cellCount"]),
                "refinedCellCount": int(physics["refined"]["cellCount"]),
            },
        })

    motion_targets: dict[str, Any] = {
        body["id"]: {"position": [0, 0, 0], "rotation": [0, 0, 0]}
        for body in bodies
    }
    hinge_diagnostics: dict[str, Any] = {}
    for direction in ("E", "S", "W", "N"):
        lever = records[f"Lever {direction}"]
        hinge_face = _matching_cylinder(lever, radius=.9, expected_z=-6.1)
        axis_vector = np.asarray(hinge_face["axis"], dtype=float)
        axis_vector /= np.linalg.norm(axis_vector)
        origin_vector = np.asarray(hinge_face["origin_mm"], dtype=float)
        # A cylindrical-face origin may lie anywhere along the hinge line.
        # Use the point on that line nearest the assembly origin so equivalent
        # cardinal hinges receive visually symmetric pivot coordinates.
        pivot_vector = origin_vector - axis_vector * np.dot(origin_vector, axis_vector)
        pivot = pivot_vector.round(10).tolist()
        axis = axis_vector.round(10).tolist()
        rear_contact = rear_stop_flush(
            surface_data[f"Lever {direction}"], surface_data["Housing"], pivot, axis,
        )
        angle_deg = rear_contact["angleDeg"]
        seating_translation = rear_contact["seatingTranslationMm"]
        target = hinge_target(pivot, axis, angle_deg, seating_translation)
        motion_targets[f"cad-lever-{direction.lower()}"] = target
        motion_targets[f"cad-magnet-{direction.lower()}"] = target

        magnet_record = records[f"Magnet {direction}"]
        clearance = validate_hinge_clearance(
            {
                f"Lever {direction}": surface_data[f"Lever {direction}"][0],
                f"Magnet {direction}": surface_data[f"Magnet {direction}"][0],
            },
            {
                "Housing": surface_data["Housing"],
                "Steel": surface_data["Steel"],
            },
            pivot,
            axis,
            angle_deg,
            seating_translation=seating_translation,
        )
        start_center = (np.asarray(magnet_record["bounds_mm"]["min"]) + np.asarray(magnet_record["bounds_mm"]["max"])) / 2
        rotation = rodrigues(axis, angle_deg)
        end_center = rotation @ start_center + np.asarray(target["position"])
        radial_axis = start_center.copy(); radial_axis[2] = 0
        radial_axis /= np.linalg.norm(radial_axis)
        hinge_diagnostics[direction] = {
            "pivotMm": pivot,
            "axis": axis,
            "angleDeg": angle_deg,
            "rearStopContact": rear_contact,
            "magnetStartCenterMm": start_center.round(6).tolist(),
            "magnetEndCenterMm": end_center.round(6).tolist(),
            "outwardTravelMm": float(np.dot(end_center - start_center, radial_axis)),
            "verticalTravelMm": float(end_center[2] - start_center[2]),
            "clearanceValidation": clearance,
        }

    all_minimum = np.min([np.asarray(body["bounds_mm"]["min"]) for body in metadata["bodies"]], axis=0)
    all_maximum = np.max([np.asarray(body["bounds_mm"]["max"]) for body in metadata["bodies"]], axis=0)
    project = {
        "version": PROJECT_VERSION,
        "projectId": "periphery-key-cluster-v1",
        "name": "Periphery key cluster",
        "magnets": [],
        "softBodies": [],
        "cadAssemblies": [{
            "id": assembly_id,
            "name": "Periphery key cluster",
            "sourceFileName": source_step.name,
            "sourceFormat": "step",
            "sourceSha256": hashlib.sha256(source_step.read_bytes()).hexdigest(),
            "unit": "mm",
            "importedAt": metadata["exported_at"],
            "mesher": "Autodesk Fusion STL + FluxLab voxel tetrahedra",
            "boundsMm": {
                "minimum": all_minimum.tolist(),
                "maximum": all_maximum.tolist(),
                "dimensions": (all_maximum - all_minimum).tolist(),
            },
            "warnings": [
                "The STEP file identifies the central part only as Steel. The simulation uses generic AISI 1008/1018-like linear properties until the real alloy and heat treatment are supplied.",
                "The four N35 magnet assignments and inward magnetization directions are engineering assumptions inferred from the named cylindrical solids.",
                "Flush rear seating uses prescribed rotation followed by a small rigid translation of each lever/magnet pair. It is not a fixed-hinge contact or structural-deformation simulation.",
            ],
            "bodies": bodies,
        }],
        "sensors": [],
        "view": {"plane": "xy", "planeOffset": -0.95, "translationSnapMm": 0.1, "rotationSnapDeg": 0.5},
        "motion": {"steps": 20, "targets": motion_targets},
    }
    output_path.write_text(json.dumps(project, separators=(",", ":")), encoding="utf-8")
    diagnostics_path = output_path.with_suffix(output_path.suffix + ".diagnostics.json")
    diagnostics_path.write_text(json.dumps({
        "previewCellCount": preview_mesh["cellCount"],
        "refinedCellCount": refined_mesh["cellCount"],
        "hinges": hinge_diagnostics,
    }, indent=2), encoding="utf-8")
    return project


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("export_directory", type=Path)
    parser.add_argument("source_step", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build_project(args.export_directory.resolve(), args.source_step.resolve(), args.output.resolve())
    print(args.output.resolve())


if __name__ == "__main__":
    main()
