"""Losslessly unpack a portable project for a loopback-only browser fixture.

Does not alter the source project, its identity, geometry, materials or motion.
"""
import argparse
import gzip
import json
from pathlib import Path
import uuid
import numpy as np

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--periphery-steel-step", type=Path)
    parser.add_argument("--package", type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Retain previous fixtures; choose a new output path")
    encoded = args.project.read_bytes()
    data = json.loads(gzip.decompress(encoded) if encoded[:2] == b"\x1f\x8b" else encoded)
    if args.periphery_steel_step:
        # Explicit physical snapshots, not force fitting or a silent primitive
        # approximation. Refuse any project other than the confirmed prototype.
        magnets = steel = 0
        for assembly in data.get("cadAssemblies", []):
            for body in assembly["bodies"]:
                if body["role"] == "permanent_magnet":
                    vertices = np.asarray(body["surfaceMesh"]["vertices"])
                    center = (np.asarray(body["boundsMm"]["minimum"])+body["boundsMm"]["maximum"])/2
                    if not np.allclose(center, (vertices.min(axis=0)+vertices.max(axis=0))/2, rtol=0, atol=1e-4):
                        raise ValueError("CAD bounds and rendered cylinder center disagree")
                    axis = np.asarray(body["magnet"]["magnetizationDirection"], dtype=float)
                    axis /= np.linalg.norm(axis)
                    delta = vertices-center
                    axial = delta@axis
                    radial = np.linalg.norm(delta-np.outer(axial, axis), axis=1)
                    if abs(np.ptp(axial)-1.5) > 1e-4 or abs(2*radial.max()-3.2) > 1e-4:
                        raise ValueError("Physical snapshot requires confirmed D3.2 x 1.5 mm magnets")
                    body["solverGeometry"] = {"kind": "cylinder", "centerMm": center.tolist(), "axis": axis.tolist(),
                        "diameterMm": 3.2, "heightMm": 1.5}
                    magnets += 1
                elif body["role"] == "soft_magnetic":
                    if body["name"] != "Steel" or body["position"] != [0,0,0] or body["rotation"] != [0,0,0]:
                        raise ValueError("Expected the unchanged, canonical Periphery steel body")
                    body["solverGeometry"] = {"kind": "step", "text": args.periphery_steel_step.read_text(encoding="latin-1"), "originMm": [0,0,0]}
                    steel += 1
        if magnets != 4 or steel != 1:
            raise ValueError("Expected exactly four physical magnets and one steel housing")
        data["name"] += " · CPU nonlinear"
        data["projectId"] = str(uuid.uuid4())
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    if args.package:
        if args.package.exists():
            parser.error("Package exists; retain the earlier project")
        args.package.write_bytes(gzip.compress(json.dumps(data, separators=(",", ":"), allow_nan=False).encode()))
    print(json.dumps({"source": str(args.project), "fixture": str(args.output), "name": data.get("name")}))
