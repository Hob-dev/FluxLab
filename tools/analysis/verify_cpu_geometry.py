"""Read-only physical-geometry checks for a generated Periphery CPU project."""
import argparse
from copy import deepcopy
import gzip
import json
from pathlib import Path
import sys
import magpylib as magpy
import numpy as np
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.nonlinear_geometry import cad_source
from magpylib_material_response.fem._step import exact_solid
from periphery_nonlinear_fem import build_magnets


def verify(project):
    magnets, records = build_magnets(project, 0)
    reference = dict(zip((row["name"] for row in records), magnets))
    tested = []
    for body in project["cadAssemblies"][0]["bodies"]:
        if body["role"] not in ("soft_magnetic", "permanent_magnet"):
            continue
        payload = {**body, **body.get("magnet", {}), "surfaceVertices": body["surfaceMesh"]["vertices"],
            "surfaceTriangles": body["surfaceMesh"]["triangles"]}
        for angles in ([0,0,0], [0,0,90], [180,0,0], [20,30,40]):
            moved = deepcopy(payload)
            moved["position"], moved["rotation"] = [2,-3,1], angles
            result = cad_source(moved)
            r = Rotation.from_euler("xyz", angles, degrees=True)
            if body["role"] == "permanent_magnet":
                original = reference[body["name"]]
                expected = magpy.magnet.Cylinder(dimension=original.dimension, polarization=original.polarization,
                    position=r.apply(original.position)+[.002,-.003,.001], orientation=r*original.orientation)
                points = np.array([[.004,.005,.006], [-.008,.003,.005]])
                np.testing.assert_allclose(magpy.getB(result, points), magpy.getB(expected, points), rtol=1e-12, atol=1e-12)
            else:
                assert abs(exact_solid(result).mass*1e9/body["volumeMm3"]-1) < 1e-6
                np.testing.assert_allclose(result.position, [.002,-.003,.001], atol=1e-12)
        if body["role"] == "permanent_magnet":
            bad = deepcopy(payload)
            bad["solverGeometry"]["diameterMm"] += .1
            try:
                cad_source(bad)
            except ValueError:
                pass
            else:
                raise AssertionError("Mismatched physical geometry was accepted")
        tested.append(body["name"])
    print(json.dumps({"status": "pass", "bodies": tested, "rotations": 4, "fieldTolerance": 1e-12,
        "unchangedTransforms": True, "scope": "physical snapshot mechanics, not force or bench qualification"}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    args = parser.parse_args()
    raw = args.project.read_bytes()
    verify(json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw))
