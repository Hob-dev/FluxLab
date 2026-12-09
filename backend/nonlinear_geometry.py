"""Validated optional CAD physics snapshots for the isolated CPU worker."""
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

import magpylib as magpy
import numpy as np
from scipy.spatial.transform import Rotation
from magpylib_material_response.fem import from_step
from magpylib_material_response.fem._step import exact_box
from backend.motion_load import cad_cylinder


@lru_cache(maxsize=2)
def _step_template(text):
    if len(text) > 10_000_000 or not text.lstrip().startswith("ISO-10303-21;"):
        raise ValueError("Invalid bounded exact STEP snapshot")
    with TemporaryDirectory() as folder:
        path = Path(folder)/"solid.step"
        path.write_bytes(text.encode("latin-1"))
        return from_step(path, polarization=(0, 0, 0))


def cad_source(body):
    if (body.get("solverGeometry") or {}).get("kind") == "cylinder":
        return cad_cylinder(body)
    vertices = np.asarray(body["surfaceVertices"], dtype=float)
    faces = np.asarray(body["surfaceTriangles"], dtype=int)
    rotation = Rotation.from_euler("xyz", body["rotation"], degrees=True)
    position = np.asarray(body["position"])/1000
    geometry = body.get("solverGeometry")
    if geometry and geometry["kind"] == "step":
        source = _step_template(geometry["text"]).copy()
        origin = np.asarray(geometry["originMm"], dtype=float)
        bounds = np.asarray(exact_box(source))*1000-origin
        displayed = np.array([vertices.min(axis=0), vertices.max(axis=0)])
        if not np.allclose(bounds, displayed, rtol=0, atol=.005):
            raise ValueError(f"{body['name']}: exact STEP envelope does not match its CAD surface")
        source.position = position-rotation.apply(origin/1000)
        source.orientation = rotation
        polarization_transform = Rotation.identity()
    else:
        source = magpy.magnet.TriangularMesh(vertices=vertices/1000, faces=faces,
            polarization=(0,0,0), check_open="raise", reorient_faces=True,
            position=position, orientation=rotation)
        polarization_transform = Rotation.identity()
    if body["role"] == "permanent_magnet":
        axis = np.asarray(body["magnetizationDirection"], dtype=float)
        source.polarization = polarization_transform.apply(axis/np.linalg.norm(axis))*body["remanence"]*body["polarity"]/1000
    return source
