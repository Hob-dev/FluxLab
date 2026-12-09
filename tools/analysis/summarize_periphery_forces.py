"""Collect completed force runs, numerical audits, and conditional sizing."""
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "fusion-exporter"))
from build_fluxlab_project import points_inside_mesh, rodrigues


def load(name):
    return json.loads((ROOT / "outputs" / name).read_text())


def main():
    reference = load("periphery-force-reference-and-image.json")["reference"]
    preview = load("periphery-force-actual-2mm-preview-east.json")["current"]
    refined = load("periphery-force-actual-2mm-refined-all.json")["current"]
    east500 = load("periphery-force-actual-2mm-refined-east500.json")["current"]
    project_path = Path.home() / "Downloads/Periphery-key-cluster.fluxlab"
    project = json.loads(project_path.read_text())
    steel = next(body for body in project["cadAssemblies"][0]["bodies"] if body["name"] == "Steel")
    rows = []
    for name in ["Magnet N", "Magnet E", "Magnet S", "Magnet W"]:
        start = refined[0]["magnets"][name]["steelOnly"]
        end = refined[1]["magnets"][name]["steelOnly"]
        rows.append({"magnet": name, "startN": start["attractionN"], "endN": end["attractionN"], "startGf": start["attractionN"] / .00980665, "endGf": end["attractionN"] / .00980665, "startForceVectorN": start["forceN"], "endForceVectorN": end["forceN"], "startTorqueNmm": start["hingeTorqueNmm"], "endTorqueNmm": end["hingeTorqueNmm"]})
    target_start = reference["East"]["start"]["attractionN"]
    target_end = reference["East"]["end"]["attractionN"]
    candidates = []
    for name in ["periphery-force-size-2p8.json", "periphery-force-size-3p1.json", "periphery-force-size-3p2.json"]:
        run = load(name)["current"]
        start = run[0]["magnets"]["Magnet E"]["steelOnly"]["attractionN"]
        end = run[1]["magnets"]["Magnet E"]["steelOnly"]["attractionN"]
        candidates.append({"diameterMm": run[0]["diameterMm"], "lengthMm": 1.5, "grade": "N35", "startN": start, "endN": end, "startErrorPercent": 100 * (start / target_start - 1), "endErrorPercent": 100 * (end / target_end - 1), "scope": "East lever readout; all four CAD magnets enlarged jointly in analysis only", "validatedForHardware": False})
    meshes = {}
    for quality, mesh in steel["physicsMeshes"].items():
        points = np.array(mesh["vertices"])[np.array(mesh["tetrahedra"])]
        volume = float(np.abs(np.linalg.det(np.stack([points[:, 1] - points[:, 0], points[:, 2] - points[:, 0], points[:, 3] - points[:, 0]], axis=-1))).sum() / 6)
        meshes[quality] = {"cellCount": len(points), "meshedVolumeMm3": volume, "CADVolumeMm3": steel["volumeMm3"], "volumeErrorPercent": 100 * (volume / steel["volumeMm3"] - 1)}
    vertices = np.array(steel["surfaceMesh"]["vertices"])
    triangles = np.array(steel["surfaceMesh"]["triangles"])
    samples = np.random.default_rng(4821).uniform(vertices.min(0), vertices.max(0), (3000, 3))
    inside = points_inside_mesh(samples, vertices, triangles)
    shape_symmetry = {str(angle): int(np.count_nonzero(inside != points_inside_mesh(samples @ rodrigues([0, 0, 1], angle).T, vertices, triangles))) for angle in [90, 180, 270]}
    force_symmetry = 100 * (max(row["startN"] for row in rows) / min(row["startN"] for row in rows) - 1)
    convergence = {}
    for frame in [0, 1]:
        coarse = preview[frame]["magnets"]["Magnet E"]["steelOnly"]["attractionN"]
        fine = refined[frame]["magnets"]["Magnet E"]["steelOnly"]["attractionN"]
        quadrature500 = east500[frame]["magnets"]["Magnet E"]["steelOnly"]["attractionN"]
        convergence["start" if frame == 0 else "end"] = {"previewN": coarse, "refinedN": fine, "materialMeshChangePercent": 100 * (fine / coarse - 1), "forceQuadrature500To1000ChangePercent": 100 * (fine / quadrature500 - 1), "refinedMaterialValidity": refined[frame]["material"]}
    report = {
        "projectSha256": sha256(project_path.read_bytes()).hexdigest(),
        "model": {"magnetDiameterMm": 2.0, "CADClearanceBodyDiameterMm": 2.2, "diameterProvenance": "User confirmed the 2.2 mm Fusion solids are clearance models for actual 2.0 mm magnets", "magnetLengthMm": 1.5, "magnetGrade": "assumed N35", "remanenceT": 1.195, "steel": steel["softMaterial"], "motion": "saved flush-seating motion, including its final prescribed translation", "sceneModified": False},
        "reconstructedReference": reference,
        "currentRefinedSteelOnly": rows,
        "sizingScreen": candidates,
        "audits": {"meshes": meshes, "CADRotationalSymmetryMismatchesOutOf3000": shape_symmetry, "largestToSmallestStartForceSpreadPercent": force_symmetry, "convergence": convergence},
        "status": "NOT VALIDATED FOR HARDWARE SIZING: material mesh convergence, cardinal symmetry, and linear saturation validity fail",
        "finding": "FL-CAD-FORCE-001: nonconforming coarse/asymmetric voxel soft meshes make rotationally equivalent forces disagree; the existing saturation warning is also exceeded.",
        "sizingConclusion": "2.8 mm matches start only; 3.2 mm is the closest of tested sizes for both pull endpoints, but none is hardware-qualified and force matching is not keypress-force matching.",
        "sources": ["https://magpylib.readthedocs.io/en/5.2.0/_pages/user_guide/docs/docs_forcecomp.html", "https://magpylib-material-response.readthedocs.io/en/stable/examples/holding_magnet.html"],
    }
    destination = ROOT / "outputs/periphery-force-study-summary.json"
    destination.write_text(json.dumps(report, indent=2))
    print(json.dumps({"current": rows, "candidates": candidates, "audits": report["audits"]}, indent=2))
    print(destination)


if __name__ == "__main__":
    main()
