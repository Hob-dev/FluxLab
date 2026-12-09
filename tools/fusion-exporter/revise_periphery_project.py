"""Replace Periphery lever/magnet CAD while preserving its accepted motion/materials.

This targeted revision deliberately reuses the unchanged steel volume mesh. It
does not repair or qualify that mesh for forces, or optimize a manufactured part.
"""
from __future__ import annotations

import argparse
from collections import Counter
from copy import deepcopy
from datetime import datetime, timezone
import gzip
import hashlib
import json
import math
from pathlib import Path

import numpy as np

from build_fluxlab_project import read_binary_stl, dummy_physics_mesh, validate_hinge_clearance


def read_project(path: Path) -> dict:
    data = path.read_bytes()
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    return json.loads(data)


def revise_project(base: dict, export_directory: Path, source_step: Path) -> tuple[dict, dict]:
    metadata = json.loads((export_directory / "assembly.json").read_text(encoding="utf-8"))
    records = {record["name"]: record for record in metadata["bodies"]}
    project = deepcopy(base)
    if base.get("version") != 8 or len(base["cadAssemblies"]) != 1:
        raise ValueError("Expected the saved Periphery v8 CAD project")
    assembly = project["cadAssemblies"][0]
    if set(records) != {body["name"] for body in assembly["bodies"]}:
        raise ValueError("Exported body names differ from the original assembly")
    surfaces = {}
    checks = []
    for body in assembly["bodies"]:
        record = records[body["name"]]
        bounds = record["bounds_mm"]
        if body["position"] != [0, 0, 0] or body["rotation"] != [0, 0, 0]:
            raise ValueError("Expected canonical zero transforms for native-world-space Fusion meshes")
        body["sourceFileName"] = source_step.name
        if body["name"] in ("Housing", "Steel"):
            if abs(record["volume_mm3"] - body["volumeMm3"]) > 1e-5:
                raise ValueError("Supposedly unchanged solid has changed: " + body["name"])
            for old, new in ((body["boundsMm"]["minimum"], bounds["min"]), (body["boundsMm"]["maximum"], bounds["max"])):
                if not np.allclose(old, new, rtol=0, atol=1e-5):
                    raise ValueError("Unchanged body's bounds changed")
            surfaces[body["name"]] = (np.array(body["surfaceMesh"]["vertices"]), np.array(body["surfaceMesh"]["triangles"]))
            continue
        vertices, triangles = read_binary_stl(export_directory / record["mesh_file"])
        edges = Counter(tuple(sorted((int(a), int(b)))) for face in triangles for a, b in zip(face, np.roll(face, -1)))
        bad_edges = sum(count != 2 for count in edges.values())
        if bad_edges:
            raise ValueError(f"{body['name']} is not a closed two-manifold STL: {bad_edges} edges")
        dimensions = np.array(bounds["max"]) - bounds["min"]
        body["boundsMm"] = {"minimum": bounds["min"], "maximum": bounds["max"], "dimensions": dimensions.tolist()}
        body["volumeMm3"] = record["volume_mm3"]
        body["surfaceMesh"] = {"vertices": vertices.tolist(), "triangles": triangles.tolist()}
        dummy = dummy_physics_mesh(bounds)
        body["physicsMeshes"] = {"preview": dummy, "refined": deepcopy(dummy)}
        body["diagnostics"] = {"closed": True, "openEdgeCount": 0, "triangleCount": len(triangles),
            "previewCellCount": dummy["cellCount"], "refinedCellCount": dummy["cellCount"]}
        surfaces[body["name"]] = (vertices, triangles)
        if body["name"].startswith("Magnet "):
            cylinder, = record["cylindrical_faces"]
            if abs(cylinder["radius_mm"] - 1.6) > 1e-6 or abs(record["volume_mm3"] - math.pi * 1.6**2 * 1.5) > 1e-4:
                raise ValueError("Expected physical D3.2 x 1.5 mm magnets, not clearance proxies")
            if not np.allclose(body["magnet"]["magnetizationDirection"], cylinder["axis"], atol=1e-8):
                raise ValueError("Native magnet axis changed")
            checks.append({"name": body["name"], "diameterMm": 3.2, "thicknessMm": 1.5,
                "centerMm": ((np.array(bounds["min"]) + bounds["max"]) / 2).tolist(), "closed": True})
        elif body["name"].startswith("Lever "):
            seats = [c for c in record["cylindrical_faces"] if abs(c["radius_mm"] - 1.7) < 1e-6]
            if not seats:
                raise ValueError("Enlarged D3.4 mm magnet seat missing")
    clearances = {}
    for direction in "NESW":
        target = project["motion"]["targets"]["cad-magnet-" + direction.lower()]
        lever_target = project["motion"]["targets"]["cad-lever-" + direction.lower()]
        if target != lever_target:
            raise ValueError("Lever and magnet motion differ")
        hinge = target["hinge"]
        clearances[direction] = validate_hinge_clearance(
            {name: surfaces[name][0] for name in ("Lever " + direction, "Magnet " + direction)},
            {name: surfaces[name] for name in ("Housing", "Steel")}, hinge["pivot"], hinge["axis"], hinge["angleDeg"],
            frame_count=project["motion"]["steps"], seating_translation=hinge.get("seatingTranslation"))
    project["projectId"] = "periphery-d3p2-n35-prototype-20261119"
    project["name"] = "Periphery D3.2 N35 prototype"
    project["savedAt"] = datetime.now(timezone.utc).isoformat()
    assembly.update(name=project["name"], sourceFileName=source_step.name,
        sourceSha256=hashlib.sha256(source_step.read_bytes()).hexdigest(), importedAt=metadata["exported_at"])
    assembly["warnings"].append("Prototype revision: actual magnets D3.2 x 1.5 mm N35, lever pockets D3.4 mm. Original centers, steel mesh/material, and accepted hinge/seating motion retained. This diameter is an unqualified screening candidate; FL-CAD-FORCE-001 convergence and nonlinear-saturation failures remain unresolved.")
    assert project["motion"] == base["motion"]
    assert next(b for b in assembly["bodies"] if b["name"] == "Steel")["physicsMeshes"] == next(b for b in base["cadAssemblies"][0]["bodies"] if b["name"] == "Steel")["physicsMeshes"]
    return project, {"magnets": checks, "pocketDiameterMm": 3.4, "diametralClearanceMm": .2,
        "motionUnchanged": True, "steelPhysicsMeshUnchanged": True, "clearanceDiagnostics": clearances,
        "forceQualified": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("export_directory", type=Path)
    parser.add_argument("source_step", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.output.exists():
        raise ValueError("Refusing to overwrite an existing project")
    project, report = revise_project(read_project(args.base), args.export_directory, args.source_step)
    encoded = json.dumps(project, separators=(",", ":"), allow_nan=False).encode()
    args.output.write_bytes(gzip.compress(encoded, mtime=0))
    args.output.with_suffix(".verification.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
