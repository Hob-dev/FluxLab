from __future__ import annotations

from collections import Counter
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from time import perf_counter
from typing import Any, Iterator

import gmsh
import numpy as np


SUPPORTED_CAD_EXTENSIONS = {".step", ".stp"}
MAX_CAD_UPLOAD_BYTES = 50 * 1024 * 1024
MAX_CAD_BODIES = 64
MAX_DISPLAY_TRIANGLES = 250_000
MAX_TETRAHEDRA_PER_QUALITY = 24_000
PHYSICS_TARGETS = {"preview": 96, "refined": 384}

_GMSH_LOCK = Lock()


class CadImportError(ValueError):
    """Raised when a CAD file cannot be converted into safe FluxLab bodies."""


@contextmanager
def _gmsh_session() -> Iterator[None]:
    with _GMSH_LOCK:
        gmsh.initialize(["fluxlab-cad-import"], run=False)
        try:
            gmsh.option.setNumber("General.Terminal", 0)
            gmsh.option.setNumber("General.Verbosity", 1)
            gmsh.option.setString("Geometry.OCCTargetUnit", "MM")
            gmsh.option.setNumber("Geometry.OCCImportLabels", 1)
            gmsh.model.add("FluxLab CAD import")
            yield
        finally:
            gmsh.finalize()


def _safe_name(value: str, fallback: str) -> str:
    normalized = " ".join(value.replace("\x00", " ").split()).strip()
    return (normalized or fallback)[:120]


def _all_node_coordinates() -> dict[int, np.ndarray]:
    node_tags, coordinates, _ = gmsh.model.mesh.getNodes()
    points = np.asarray(coordinates, dtype=float).reshape(-1, 3)
    return {int(tag): point for tag, point in zip(node_tags, points, strict=True)}


def _surface_for_volume(volume_tag: int, center: np.ndarray) -> dict[str, Any]:
    coordinates = _all_node_coordinates()
    boundary_surfaces = gmsh.model.getBoundary(
        [(3, volume_tag)],
        combined=False,
        oriented=True,
        recursive=False,
    )
    vertex_lookup: dict[int, int] = {}
    vertices: list[list[float]] = []
    triangles: list[list[int]] = []

    for dimension, oriented_tag in boundary_surfaces:
        if dimension != 2:
            continue
        surface_tag = abs(int(oriented_tag))
        element_types, _, node_groups = gmsh.model.mesh.getElements(2, surface_tag)
        for element_type, node_tags in zip(element_types, node_groups, strict=True):
            _, element_dimension, _, node_count, _, primary_count = gmsh.model.mesh.getElementProperties(element_type)
            if element_dimension != 2 or primary_count != 3:
                continue
            elements = np.asarray(node_tags, dtype=np.int64).reshape(-1, node_count)[:, :3]
            if oriented_tag < 0:
                elements = elements[:, [0, 2, 1]]
            for element in elements:
                face: list[int] = []
                for raw_tag in element:
                    node_tag = int(raw_tag)
                    local_index = vertex_lookup.get(node_tag)
                    if local_index is None:
                        point = coordinates.get(node_tag)
                        if point is None:
                            raise CadImportError("CAD surface mesh referenced a missing node.")
                        local_index = len(vertices)
                        vertex_lookup[node_tag] = local_index
                        vertices.append((point - center).tolist())
                    face.append(local_index)
                triangles.append(face)

    if not vertices or not triangles:
        raise CadImportError(f"CAD body {volume_tag} did not produce a triangular surface mesh.")

    edge_counts: Counter[tuple[int, int]] = Counter()
    for a, b, c in triangles:
        edge_counts[tuple(sorted((a, b)))] += 1
        edge_counts[tuple(sorted((b, c)))] += 1
        edge_counts[tuple(sorted((c, a)))] += 1
    open_edge_count = sum(count != 2 for count in edge_counts.values())

    vertex_array = np.asarray(vertices, dtype=float)
    triangle_array = np.asarray(triangles, dtype=np.int64)
    a = vertex_array[triangle_array[:, 0]]
    b = vertex_array[triangle_array[:, 1]]
    c = vertex_array[triangle_array[:, 2]]
    signed_volume_mm3 = float(np.sum(np.einsum("ij,ij->i", a, np.cross(b, c))) / 6.0)

    return {
        "vertices": vertices,
        "triangles": triangles,
        "triangle_count": len(triangles),
        "closed": open_edge_count == 0,
        "open_edge_count": open_edge_count,
        "signed_volume_mm3": signed_volume_mm3,
    }


def _tetra_mesh_for_volume(
    volume_tag: int,
    center: np.ndarray,
    coordinates: dict[int, np.ndarray],
) -> dict[str, Any]:
    vertex_lookup: dict[int, int] = {}
    vertices: list[list[float]] = []
    tetrahedra: list[list[int]] = []
    element_types, _, node_groups = gmsh.model.mesh.getElements(3, volume_tag)
    for element_type, node_tags in zip(element_types, node_groups, strict=True):
        name, dimension, _, node_count, _, primary_count = gmsh.model.mesh.getElementProperties(element_type)
        if dimension != 3 or primary_count != 4 or "tetra" not in name.lower():
            continue
        elements = np.asarray(node_tags, dtype=np.int64).reshape(-1, node_count)[:, :4]
        for element in elements:
            cell: list[int] = []
            for raw_tag in element:
                node_tag = int(raw_tag)
                local_index = vertex_lookup.get(node_tag)
                if local_index is None:
                    point = coordinates.get(node_tag)
                    if point is None:
                        raise CadImportError("CAD volume mesh referenced a missing node.")
                    local_index = len(vertices)
                    vertex_lookup[node_tag] = local_index
                    vertices.append((point - center).tolist())
                cell.append(local_index)
            tetrahedra.append(cell)
    if not tetrahedra:
        raise CadImportError(f"CAD body {volume_tag} did not produce tetrahedral physics cells.")
    return {
        "vertices": vertices,
        "tetrahedra": tetrahedra,
        "cell_count": len(tetrahedra),
    }


def _volume_boundary_points(volume_tag: int) -> list[tuple[int, int]]:
    recursive = gmsh.model.getBoundary(
        [(3, volume_tag)],
        combined=False,
        oriented=False,
        recursive=True,
    )
    return [(dimension, abs(int(tag))) for dimension, tag in recursive if dimension == 0]


def _generate_physics_meshes(
    volumes: list[int],
    centers: dict[int, np.ndarray],
    masses: dict[int, float],
    target_per_body: int,
) -> dict[int, dict[str, Any]]:
    # A regular tetrahedron has V ~= 0.118*h^3. The coefficient below starts
    # deliberately coarse and is corrected using the actual first mesh.
    sizes = {
        tag: max(0.01, (max(masses[tag], 1e-9) / max(target_per_body * 0.12, 1.0)) ** (1 / 3))
        for tag in volumes
    }
    meshes: dict[int, dict[str, Any]] = {}

    for attempt in range(3):
        gmsh.model.mesh.clear()
        gmsh.option.setNumber("Mesh.MeshSizeMin", 0)
        gmsh.option.setNumber("Mesh.MeshSizeMax", 1e22)
        gmsh.option.setNumber("Mesh.MeshSizeFromPoints", 1)
        gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", 0)
        gmsh.option.setNumber("Mesh.MeshSizeExtendFromBoundary", 0)
        gmsh.option.setNumber("Mesh.Algorithm3D", 10)
        for tag in volumes:
            points = _volume_boundary_points(tag)
            if points:
                gmsh.model.mesh.setSize(points, sizes[tag])
        gmsh.model.mesh.generate(3)
        coordinates = _all_node_coordinates()
        meshes = {
            tag: _tetra_mesh_for_volume(tag, centers[tag], coordinates)
            for tag in volumes
        }
        if attempt == 2:
            break
        ratios = {
            tag: meshes[tag]["cell_count"] / target_per_body
            for tag in volumes
        }
        if all(0.55 <= ratio <= 1.8 for ratio in ratios.values()):
            break
        for tag, ratio in ratios.items():
            sizes[tag] *= max(0.65, min(1.75, ratio ** (1 / 3)))

    total_cells = sum(mesh["cell_count"] for mesh in meshes.values())
    if total_cells > MAX_TETRAHEDRA_PER_QUALITY:
        raise CadImportError(
            f"CAD physics mesh contains {total_cells:,} cells; the import limit is "
            f"{MAX_TETRAHEDRA_PER_QUALITY:,}. Remove tiny features or split the assembly."
        )
    return meshes


def import_step_bytes(file_name: str, content: bytes) -> dict[str, Any]:
    extension = Path(file_name).suffix.lower()
    if extension not in SUPPORTED_CAD_EXTENSIONS:
        raise CadImportError("FluxLab CAD import currently accepts STEP files (.step or .stp).")
    if not content:
        raise CadImportError("The selected STEP file is empty.")
    if len(content) > MAX_CAD_UPLOAD_BYTES:
        raise CadImportError(f"STEP files are limited to {MAX_CAD_UPLOAD_BYTES // (1024 * 1024)} MB.")

    started = perf_counter()
    digest = sha256(content).hexdigest()
    temporary_path: Path | None = None
    try:
        with NamedTemporaryFile(suffix=extension, delete=False) as temporary:
            temporary.write(content)
            temporary_path = Path(temporary.name)

        with _gmsh_session():
            imported = gmsh.model.occ.importShapes(
                str(temporary_path),
                highestDimOnly=True,
                format="step",
            )
            gmsh.model.occ.synchronize()
            volumes = sorted({int(tag) for dimension, tag in imported if dimension == 3})
            if not volumes:
                volumes = [int(tag) for _, tag in gmsh.model.getEntities(3)]
            if not volumes:
                raise CadImportError("The STEP file contains no closed solid bodies.")
            if len(volumes) > MAX_CAD_BODIES:
                raise CadImportError(
                    f"The STEP assembly contains {len(volumes)} solid bodies; the current limit is {MAX_CAD_BODIES}."
                )

            bounds: dict[int, tuple[float, float, float, float, float, float]] = {
                tag: tuple(float(value) for value in gmsh.model.getBoundingBox(3, tag))
                for tag in volumes
            }
            centers = {
                tag: np.asarray([
                    (bounds[tag][0] + bounds[tag][3]) / 2,
                    (bounds[tag][1] + bounds[tag][4]) / 2,
                    (bounds[tag][2] + bounds[tag][5]) / 2,
                ])
                for tag in volumes
            }
            masses = {tag: float(gmsh.model.occ.getMass(3, tag)) for tag in volumes}

            assembly_min = np.min(np.asarray([bounds[tag][:3] for tag in volumes]), axis=0)
            assembly_max = np.max(np.asarray([bounds[tag][3:] for tag in volumes]), axis=0)
            assembly_diagonal = float(np.linalg.norm(assembly_max - assembly_min))
            display_size = max(0.02, assembly_diagonal / 90)
            gmsh.option.setNumber("Mesh.MeshSizeMin", display_size * 0.3)
            gmsh.option.setNumber("Mesh.MeshSizeMax", display_size * 2.5)
            gmsh.option.setNumber("Mesh.MeshSizeFromPoints", 1)
            gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", 14)
            gmsh.option.setNumber("Mesh.MeshSizeExtendFromBoundary", 1)
            gmsh.model.mesh.generate(2)
            surfaces = {
                tag: _surface_for_volume(tag, centers[tag])
                for tag in volumes
            }
            triangle_total = sum(surface["triangle_count"] for surface in surfaces.values())
            if triangle_total > MAX_DISPLAY_TRIANGLES:
                raise CadImportError(
                    f"CAD display mesh contains {triangle_total:,} triangles; the current limit is "
                    f"{MAX_DISPLAY_TRIANGLES:,}. Simplify tiny fillets or split the assembly."
                )

            preview_meshes = _generate_physics_meshes(
                volumes,
                centers,
                masses,
                PHYSICS_TARGETS["preview"],
            )
            refined_meshes = _generate_physics_meshes(
                volumes,
                centers,
                masses,
                PHYSICS_TARGETS["refined"],
            )

            bodies: list[dict[str, Any]] = []
            warnings: list[str] = []
            for index, tag in enumerate(volumes, start=1):
                raw_name = gmsh.model.getEntityName(3, tag)
                name = _safe_name(raw_name, f"Body {index}")
                body_bounds = bounds[tag]
                dimensions = [
                    body_bounds[3] - body_bounds[0],
                    body_bounds[4] - body_bounds[1],
                    body_bounds[5] - body_bounds[2],
                ]
                surface = surfaces[tag]
                if not surface["closed"]:
                    warnings.append(
                        f"{name} has {surface['open_edge_count']} non-manifold or open display-mesh edges."
                    )
                try:
                    red, green, blue, alpha = gmsh.model.getColor(3, tag)
                    color = [int(red), int(green), int(blue), int(alpha)]
                except Exception:  # pragma: no cover - Gmsh color support differs by STEP producer
                    color = [132, 144, 140, 255]
                bodies.append({
                    "source_id": f"{digest}-volume-{tag}",
                    "name": name,
                    "position": centers[tag].tolist(),
                    "rotation": [0.0, 0.0, 0.0],
                    "bounds_mm": {
                        "minimum": list(body_bounds[:3]),
                        "maximum": list(body_bounds[3:]),
                        "dimensions": dimensions,
                    },
                    "volume_mm3": masses[tag],
                    "color_rgba": color,
                    "surface_mesh": {
                        "vertices": surface["vertices"],
                        "triangles": surface["triangles"],
                    },
                    "physics_meshes": {
                        "preview": preview_meshes[tag],
                        "refined": refined_meshes[tag],
                    },
                    "diagnostics": {
                        "closed": surface["closed"],
                        "open_edge_count": surface["open_edge_count"],
                        "triangle_count": surface["triangle_count"],
                        "preview_cell_count": preview_meshes[tag]["cell_count"],
                        "refined_cell_count": refined_meshes[tag]["cell_count"],
                    },
                })

            return {
                "file_name": Path(file_name).name,
                "format": "step",
                "unit": "mm",
                "sha256": digest,
                "body_count": len(bodies),
                "triangle_count": triangle_total,
                "preview_cell_count": sum(mesh["cell_count"] for mesh in preview_meshes.values()),
                "refined_cell_count": sum(mesh["cell_count"] for mesh in refined_meshes.values()),
                "bounds_mm": {
                    "minimum": assembly_min.tolist(),
                    "maximum": assembly_max.tolist(),
                    "dimensions": (assembly_max - assembly_min).tolist(),
                },
                "bodies": bodies,
                "warnings": warnings,
                "import_ms": (perf_counter() - started) * 1000,
                "mesher": f"Gmsh {gmsh.__version__} / OpenCASCADE",
            }
    except CadImportError:
        raise
    except Exception as error:
        raise CadImportError(f"STEP import failed: {error}") from error
    finally:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)
