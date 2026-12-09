"""Retest the existing linear solver on true-STEP meshes without changing a project."""
import gzip
import json
from pathlib import Path
import sys
from time import perf_counter

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools/fusion-exporter"))
from backend.main import CadMagneticBody, SimulationRequest, simulate
from build_fluxlab_project import hinge_frame_pose
from scipy.spatial.transform import Rotation


def request_for(project, mesh, progress):
    bodies = []
    for b in project["cadAssemblies"][0]["bodies"]:
        if b["role"] not in ("permanent_magnet", "soft_magnetic"):
            continue
        target = project["motion"]["targets"][b["id"]]
        position, rotation = b["position"], b["rotation"]
        if "hinge" in target:
            h = target["hinge"]
            matrix, translation = hinge_frame_pose(h["pivot"], h["axis"], h["angleDeg"], progress, h.get("seatingTranslation"))
            position, rotation = translation.tolist(), Rotation.from_matrix(matrix).as_euler("xyz", degrees=True).tolist()
        bodies.append(CadMagneticBody(id=b["id"], sourceId=b["sourceId"], name=b["name"], role=b["role"],
            position=position, rotation=rotation, boundsDimensions=b["boundsMm"]["dimensions"],
            cadVolumeMm3=b["volumeMm3"],
            surfaceVertices=b["surfaceMesh"]["vertices"] if b["role"] == "permanent_magnet" else [],
            surfaceTriangles=b["surfaceMesh"]["triangles"] if b["role"] == "permanent_magnet" else [],
            physicsVertices=mesh["vertices"] if b["role"] == "soft_magnetic" else [],
            tetrahedra=mesh["tetrahedra"] if b["role"] == "soft_magnetic" else [],
            remanence=b["magnet"]["remanence"], polarity=b["magnet"]["polarity"],
            magnetizationDirection=b["magnet"]["magnetizationDirection"], **b["softMaterial"]))
    return SimulationRequest(magnets=[], cad_bodies=bodies, field_lines=False, vector_plane=False,
        material_quality="refined")


if __name__ == "__main__":
    project = json.loads(gzip.decompress(Path(sys.argv[1]).read_bytes()))
    meshes = json.loads((ROOT / "outputs/periphery-conforming-meshes.json").read_text())["meshes"]
    results = []
    for record in meshes:
        for progress in [0, 1]:
            start = perf_counter()
            result = simulate(request_for(project, record["mesh"], progress))
            entry = {"target": record["target"], "cells": record["mesh"]["cellCount"], "progress": progress,
                "wallSeconds": perf_counter() - start, "materials": result["soft_material_results"], "solver": result["material_solver"]}
            results.append(entry)
            print(json.dumps(entry), flush=True)
            (ROOT / "outputs/periphery-conforming-linear-probe.json").write_text(json.dumps(results, indent=2))
