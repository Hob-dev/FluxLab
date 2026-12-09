"""Reproducible read-only force screening of recovered and Fusion Periphery.

Permanent-pair forces use Magpylib getFT. CAD steel forces use the existing
FluxLab joint linear material solve; saturation and mesh convergence must be
reported, never hidden. Geometry is not written back to the user's project.
"""
from __future__ import annotations

import argparse
import gzip
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
from time import perf_counter

import magpylib as magpy
import numpy as np
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools" / "fusion-exporter"))
from backend.main import CadMagneticBody, build_cad_permanent_sources
from backend.material_solver import solve_soft_materials
from build_fluxlab_project import hinge_frame_pose


def cylinder(record, diameter=2.0, meshing=4000):
    return magpy.magnet.Cylinder(
        dimension=(diameter / 1000, 1.5 / 1000),
        polarization=(0, 0, record["remanence"] / 1000 * record["polarity"]),
        position=np.array(record["position"]) / 1000,
        orientation=Rotation.from_euler("xyz", record["rotation"], degrees=True),
        meshing=meshing,
    )


def force_record(sources, target, pivot_mm=None, travel_mm=None, eps=2e-8):
    force, torque = magpy.getFT(sources, target, eps=eps)
    force = np.asarray(force).reshape(-1, 3).sum(axis=0)
    torque = np.asarray(torque).reshape(-1, 3).sum(axis=0)
    result = {"forceN": force.tolist(), "attractionN": float(np.linalg.norm(force)), "centroidTorqueNmm": (torque * 1000).tolist()}
    if pivot_mm is not None:
        pivot_torque = torque + np.cross(np.asarray(target.position) - np.asarray(pivot_mm) / 1000, force)
        result["hingeTorqueNmm"] = (pivot_torque * 1000).tolist()
    if travel_mm is not None:
        direction = np.asarray(travel_mm) / np.linalg.norm(travel_mm)
        result["returnAlongChordN"] = float(-np.dot(force, direction))
    return result


def old_reference(project, meshing):
    records = deepcopy(project["magnets"])
    # This recovered save is a later steel study. Restore every diameter to
    # the explicit eight 2 x 1.5 mm N35 baseline requested by the user.
    for item in records:
        item["dimensions"] = [2, 1.5]
    results = {}
    for direction in ["East", "South", "West", "North"]:
        fixed = next(item for item in records if item["name"] == "1" + direction)
        moving = next(item for item in records if item["name"] == "2" + direction)
        end = project["motion"]["targets"][moving["id"]]
        delta = np.array(end["position"]) - moving["position"]
        start_target = cylinder(moving, meshing=meshing)
        end_target = cylinder({**moving, **end}, meshing=meshing)
        # Infer an equivalent circular axis from the endpoints, only for torque
        # comparison. The old file itself linearly interpolates these poses.
        relative = end_target.orientation * start_target.orientation.inv()
        axis_angle = relative.as_rotvec()
        axis = axis_angle / np.linalg.norm(axis_angle)
        matrix = np.eye(3) - relative.as_matrix()
        pivot = np.linalg.lstsq(matrix, np.array(end["position"]) - relative.apply(moving["position"]), rcond=None)[0]
        pair_sources = cylinder(fixed)
        full_start = [cylinder(item) for item in records if item["id"] != moving["id"]]
        full_end = [cylinder({**item, **project["motion"]["targets"].get(item["id"], {})}) for item in records if item["id"] != moving["id"]]
        results[direction] = {
            "start": force_record(pair_sources, start_target, pivot, delta),
            "end": force_record(pair_sources, end_target, pivot, delta),
            "allEightStart": force_record(magpy.Collection(*full_start), start_target, pivot, delta),
            "allEightEnd": force_record(magpy.Collection(*full_end), end_target, pivot, delta),
            "equivalentPivotMm": pivot.tolist(), "axis": axis.tolist(),
        }
    return results


def current_scene(project, progress, quality, diameter_mm=None, meshing=1000, only_direction=None, source_diameter_mm=2.2):
    bodies = deepcopy(project["cadAssemblies"][0]["bodies"])
    targets = project["motion"]["targets"]
    magnets = []
    soft = []
    force_targets = []
    pivots = []
    rotations = []
    travels = []
    for body in bodies:
        if not body.get("visible", True):
            continue
        target = targets[body["id"]]
        if target.get("hinge"):
            hinge = target["hinge"]
            rotation, translation = hinge_frame_pose(hinge["pivot"], hinge["axis"], hinge["angleDeg"], progress, hinge.get("seatingTranslation"))
        else:
            rotation = Rotation.from_euler("xyz", body["rotation"], degrees=True).as_matrix()
            translation = np.array(body["position"], float)
        surface = body["surfaceMesh"]
        if body["role"] == "permanent_magnet":
            center = (np.array(body["boundsMm"]["minimum"]) + body["boundsMm"]["maximum"]) / 2
            direction = np.array(body["magnet"]["magnetizationDirection"], float)
            direction /= np.linalg.norm(direction)
            original_vertices = np.array(surface["vertices"], float)
            if diameter_mm is not None:
                delta = original_vertices - center
                axial = np.outer(delta @ direction, direction)
                original_vertices = center + axial + (delta - axial) * (diameter_mm / source_diameter_mm)
            model = CadMagneticBody(
                id=body["id"], sourceId=body["sourceId"], name=body["name"], role="permanent_magnet",
                position=translation.tolist(), rotation=Rotation.from_matrix(rotation).as_euler("xyz", degrees=True).tolist(),
                surfaceVertices=original_vertices.tolist(), surfaceTriangles=surface["triangles"],
                remanence=body["magnet"]["remanence"], polarity=body["magnet"]["polarity"],
                magnetizationDirection=direction.tolist(),
            )
            magnets.extend(build_cad_permanent_sources([model]))
            # Analytic cylinder target: exact circular cross section avoids
            # force quadrature over thousands of imported display triangles.
            orientation = Rotation.from_matrix(rotation) * Rotation.align_vectors([direction], [[0, 0, 1]])[0]
            force_targets.append((body["name"], magpy.magnet.Cylinder(
                dimension=((diameter_mm or source_diameter_mm) / 1000, .0015),
                position=(rotation @ center + translation) / 1000,
                orientation=orientation, polarization=(0, 0, body["magnet"]["remanence"] / 1000), meshing=meshing,
            )))
            pivot = np.array(target["hinge"]["pivot"])
            pivot_after = rotation @ pivot + translation
            pivots.append(pivot_after)
            rotations.append((rotation, translation, center))
            end_rotation, end_translation = hinge_frame_pose(
                target["hinge"]["pivot"], target["hinge"]["axis"],
                target["hinge"]["angleDeg"], 1.0, target["hinge"].get("seatingTranslation"),
            )
            travels.append(end_rotation @ center + end_translation - center)
        elif body["role"] == "soft_magnetic":
            soft.append({
                "id": body["id"], "name": body["name"], "visible": True, "shape": "cad",
                "position": translation.tolist(), "rotation": Rotation.from_matrix(rotation).as_euler("xyz", degrees=True).tolist(),
                "physics_mesh": body["physicsMeshes"][quality], **body["softMaterial"],
            })
    solve = solve_soft_materials(magnets, soft, quality, "force-analysis", cache_policy="transient")
    # Exclude the target's own permanent field; steel sources contain the
    # induced solution from all four permanent magnets acting jointly.
    steel_sources = list(solve.sources[len(magnets):])
    steel_collection = magpy.Collection(*steel_sources, override_parent=True)
    result = {"quality": quality, "progress": progress, "diameterMm": diameter_mm or source_diameter_mm, "material": list(solve.body_results), "solver": solve.solver, "magnets": {}}
    for i, (name, force_target) in enumerate(force_targets):
        if only_direction and name != "Magnet " + only_direction:
            continue
        isolated = force_record(steel_collection, force_target, pivots[i], travels[i])
        others = magpy.Collection(*[other.copy() for j, (_, other) in enumerate(force_targets) if i != j])
        extra = force_record(others, force_target, pivots[i])
        net = {key: (np.asarray(isolated[key]) + extra[key]).tolist() for key in ("forceN", "centroidTorqueNmm", "hingeTorqueNmm")}
        net["attractionN"] = float(np.linalg.norm(net["forceN"]))
        result["magnets"][name] = {"steelOnly": isolated, "netWithOtherMagnets": net, "centerMm": (np.array(force_target.position) * 1000).tolist(), "pivotMm": pivots[i].tolist()}
    return result


def image_plane_scene(project, progress, diameter_mm, meshing):
    # Ideal infinite high-permeability plane at x=8.6 mm. This is a sanity/
    # screening comparison, not a replacement for the finite CAD steel solve.
    bodies = project["cadAssemblies"][0]["bodies"]
    body = next(item for item in bodies if item["name"] == "Magnet E")
    hinge = project["motion"]["targets"][body["id"]]["hinge"]
    R, t = hinge_frame_pose(hinge["pivot"], hinge["axis"], hinge["angleDeg"], progress, hinge.get("seatingTranslation"))
    center0 = (np.array(body["boundsMm"]["minimum"]) + body["boundsMm"]["maximum"]) / 2
    direction = np.array(body["magnet"]["magnetizationDirection"])
    orientation = Rotation.from_matrix(R) * Rotation.align_vectors([direction], [[0, 0, 1]])[0]
    center = R @ center0 + t
    target = magpy.magnet.Cylinder(dimension=(diameter_mm / 1000, .0015), position=center / 1000, orientation=orientation, polarization=(0, 0, 1.195), meshing=meshing)
    # For an ideal high-mu plane, image moment keeps normal component and
    # reverses the in-plane components. Cylinder shape is mirrored likewise.
    image_center = center.copy(); image_center[0] = 2 * 8.6 - center[0]
    moment_direction = R @ direction
    image_direction = moment_direction * np.array([1, -1, -1])
    image = magpy.magnet.Cylinder(dimension=(diameter_mm / 1000, .0015), position=image_center / 1000, orientation=Rotation.align_vectors([image_direction], [[0, 0, 1]])[0], polarization=(0, 0, 1.195))
    return force_record(image, target, np.array(hinge["pivot"]))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--current", type=Path, default=Path.home() / "Downloads/Periphery-key-cluster.fluxlab")
    parser.add_argument("--old", type=Path, default=ROOT / "public/assets/recovered-Periphery.json")
    parser.add_argument("--output", type=Path, default=ROOT / "outputs/periphery-force-comparison.json")
    parser.add_argument("--quality", choices=["preview", "refined"], default="preview")
    parser.add_argument("--meshing", type=int, default=1000)
    parser.add_argument("--diameter", type=float, default=2.0, help="Actual magnet diameter in mm; the Fusion 2.2 mm bodies are clearance proxies for the user-confirmed 2.0 mm magnets")
    parser.add_argument("--source-diameter", type=float, default=2.2, help="Diameter actually stored in the imported CAD magnet meshes; use 3.2 for the revised physical-magnet prototype")
    parser.add_argument("--image-only", action="store_true")
    parser.add_argument("--direction", choices=list("NSEW"))
    args = parser.parse_args()
    content = args.current.read_bytes()
    current = json.loads(gzip.decompress(content) if content[:2] == b"\x1f\x8b" else content)
    old = json.loads(args.old.read_text())
    started = perf_counter()
    output = {
        "method": {
            "magpylibVersion": magpy.__version__, "materialResponseVersion": "0.4.0",
            "forceMeshTarget": args.meshing, "gradientStepMetres": 2e-8,
            "currentSource": str(args.current.resolve()), "currentSha256": sha256(args.current.read_bytes()).hexdigest(),
            "referenceSource": str(args.old.resolve()), "referenceSha256": sha256(args.old.read_bytes()).hexdigest(),
            "baselineReconstruction": "All eight recovered cylinders restored to diameter 2 mm, length 1.5 mm; all permanent sources included, old soft plates excluded. Original file unchanged.",
            "currentModel": "All four CAD magnets jointly induce the saved CAD steel at its saved constant permeability. Forces exclude each target's own field. Target integration uses equivalent analytic cylinders; net permanent cross-talk uses analytic cylinders.",
            "forceDefinition": "attractionN is force vector magnitude, not finger actuation force; returnAlongChordN is the force projection opposing the start-to-end chord.",
            "torqueDefinition": "Current torque is about the assigned CAD hinge, translated with the seating slide. Reference torque uses an equivalent fixed pivot inferred from its endpoint transforms, not a saved joint.",
            "limitations": ["No nonlinear B-H or saturation solve", "CAD material properties are assumed, not specified by STEP", "Saved CAD soft meshes do not pass force convergence or cardinal symmetry checks", "Sizing screens enlarge all four magnets together while preserving length, centers, remanence, and saved motion", "A larger physical magnet needs matching CAD pockets and clearance checks"],
        },
        "reference": old_reference(old, args.meshing), "current": [],
    }
    for progress in (0, 1):
        if args.image_only:
            result = {"progress": progress, "diameterMm": args.diameter or 2.2, "imagePlane": image_plane_scene(current, progress, args.diameter or 2.2, args.meshing)}
        else:
            result = current_scene(current, progress, args.quality, args.diameter, args.meshing, args.direction, args.source_diameter)
        output["current"].append(result)
        print(json.dumps(result), flush=True)
    output["wallSeconds"] = perf_counter() - started
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(output, indent=2))
    print(args.output)


if __name__ == "__main__":
    main()
