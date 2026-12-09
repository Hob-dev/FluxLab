"""Match actual live-worker evidence to frontend-generated frame geometry.

This only audits request identities. It never solves, changes geometry, or
claims that missing reports have passed. Reports exist for extrapolated states;
source-covered states and cache hits need separate UI/API completion evidence.
"""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[2]))
from backend.main import SimulationRequest


def frame_request(project,transforms,quality):
    poses = {row["id"]:row for row in transforms}
    cad = []
    for assembly in project["cadAssemblies"]:
        for body in assembly["bodies"]:
            if not body["visible"] or body["role"] not in ("soft_magnetic","permanent_magnet"):
                continue
            mesh = body["physicsMeshes"][quality]
            pose = poses[body["id"]]
            cad.append({"id":body["id"],"sourceId":body["sourceId"],"name":body["name"],
                "role":body["role"],"visible":body["visible"],"position":pose["position"],"rotation":pose["rotation"],
                "boundsDimensions":body["boundsMm"]["dimensions"],"cadVolumeMm3":body["volumeMm3"],
                "surfaceVertices":body["surfaceMesh"]["vertices"],"surfaceTriangles":body["surfaceMesh"]["triangles"],
                "solverGeometry":body.get("solverGeometry"),
                "physicsVertices":mesh["vertices"] if body["role"] == "soft_magnetic" else [],
                "tetrahedra":mesh["tetrahedra"] if body["role"] == "soft_magnetic" else [],
                "remanence":body["magnet"]["remanence"],"polarity":body["magnet"]["polarity"],
                "magnetizationDirection":body["magnet"]["magnetizationDirection"],**body["softMaterial"]})
    def posed(bodies):
        return [{**body,"position":poses[body["id"]]["position"],"rotation":poses[body["id"]]["rotation"]} for body in bodies]
    return SimulationRequest(magnets=posed(project["magnets"]),soft_bodies=posed(project["softBodies"]),
        cad_bodies=cad,sensors=[],material_quality=quality,vector_plane=False,field_lines=False).model_dump()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project",type=Path)
    parser.add_argument("transforms",type=Path)
    parser.add_argument("reports",type=Path)
    parser.add_argument("--quality",choices=("preview","refined"),default="preview")
    args = parser.parse_args()
    raw = args.project.read_bytes()
    transforms = json.loads(args.transforms.read_text())
    if sha256(raw).hexdigest() != transforms["projectSha256"]:
        parser.error("Transform artifact belongs to another project")
    project = json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
    reports = {}
    for path in args.reports.glob("*.json"):
        report = json.loads(path.read_text())
        if "scene_key" in report:
            reports.setdefault(report["scene_key"],[]).append(path.name)
    rows = []
    for frame in transforms["frames"]:
        scene = frame_request(project,frame["transforms"],args.quality)
        key = sha256(json.dumps({k:scene.get(k) for k in ("magnets","soft_bodies","cad_bodies","material_quality")},
            sort_keys=True,separators=(",",":")).encode()).hexdigest()
        rows.append({"frame":frame["frame"],"sceneKey":key,"matchingLiveReports":reports.get(key,[])})
    print(json.dumps({"status":"identity_audit_only","frames":rows,
        "matchedFrames":sum(bool(row["matchingLiveReports"]) for row in rows),
        "scope":"Missing reports are NOT passes; combine with actual UI/API completion and numerical checks"},indent=2))
