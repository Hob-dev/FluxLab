"""Check the generated portable prototype against its preserved base and cylinders.

These are geometry/field regression checks, not nonlinear-steel or force validation.
"""
import argparse
import json
from pathlib import Path

import magpylib as magpy
import numpy as np
from scipy.spatial.transform import Rotation

from revise_periphery_project import read_project
from build_fluxlab_project import hinge_frame_pose


def validate(base: dict, prototype: dict) -> dict:
    assert base["motion"] == prototype["motion"], "Motion changed"
    assert base["projectId"] != prototype["projectId"], "Prototype must be separate"
    old = {b["name"]: b for b in base["cadAssemblies"][0]["bodies"]}
    bodies = prototype["cadAssemblies"][0]["bodies"]
    assert len(bodies) == 10
    rows = []
    for body in bodies:
        original = old[body["name"]]
        for key in ("position", "rotation", "magnet", "softMaterial", "role", "visible"):
            assert body[key] == original[key], (body["name"], key)
        if body["name"] in ("Housing", "Steel"):
            for key in ("surfaceMesh", "physicsMeshes", "boundsMm", "volumeMm3"):
                assert body[key] == original[key], (body["name"], key)
        if not body["name"].startswith("Magnet "):
            continue
        vertices = np.array(body["surfaceMesh"]["vertices"]) * .001
        triangles = np.array(body["surfaceMesh"]["triangles"])
        center = (np.array(body["boundsMm"]["minimum"]) + body["boundsMm"]["maximum"]) * .0005
        original_center = (np.array(original["boundsMm"]["minimum"]) + original["boundsMm"]["maximum"]) * .0005
        np.testing.assert_allclose(center, original_center, atol=1e-9, rtol=0)
        axis = np.array(body["magnet"]["magnetizationDirection"])
        orientation, _ = Rotation.align_vectors([axis], [[0, 0, 1]])
        cylinder = magpy.magnet.Cylinder(dimension=(.0032, .0015), position=center,
            polarization=(0, 0, 1.195), orientation=orientation)
        mesh = magpy.magnet.TriangularMesh(vertices=vertices, faces=triangles,
            polarization=axis * 1.195, reorient_faces=False)
        observers = center + np.array([.00085, .00125, .00175, .00275, .00575])[:, None] * axis
        analytic = cylinder.getB(observers)
        numeric = mesh.getB(observers)
        errors = np.linalg.norm(numeric - analytic, axis=1) / np.linalg.norm(analytic, axis=1)
        assert errors.max() < .01, (body["name"], errors.tolist())
        # Recheck the same physical body through the saved path, including seating.
        hinge = prototype["motion"]["targets"][body["id"]]["hinge"]
        for index in range(prototype["motion"]["steps"]):
            matrix, translation = hinge_frame_pose(hinge["pivot"], hinge["axis"], hinge["angleDeg"],
                index / (prototype["motion"]["steps"] - 1), hinge.get("seatingTranslation"))
            rotation = Rotation.from_matrix(matrix)
            transformed = magpy.magnet.TriangularMesh(vertices=vertices, faces=triangles,
                polarization=axis * 1.195, reorient_faces=False,
                orientation=rotation, position=translation * .001)
            transformed_observers = observers @ matrix.T + translation * .001
            np.testing.assert_allclose(transformed.getB(transformed_observers), numeric @ matrix.T, atol=1e-10, rtol=1e-9)
        rows.append({"name": body["name"], "analyticCylinderMaxFieldErrorPercent": float(errors.max() * 100),
            "rigidFramesVerified": prototype["motion"]["steps"]})
    assert len(rows) == 4
    return {"status": "passed", "motionPreserved": True, "steelAndHousingUnchanged": True,
        "magnetFields": rows, "forceValidation": "NOT PASSED: existing mesh convergence and nonlinear-model limits"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("prototype", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    report = validate(read_project(args.base), read_project(args.prototype))
    args.output.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
