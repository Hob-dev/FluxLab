"""Strict API material/observer check at a real frontend-exported pose.

Does not edit projects or claim force convergence/physical bench validation.
Run only against the opt-in CPU service; keeps the server's strict gates.
"""
import argparse
import gzip
from hashlib import sha256
import json
import math
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import uuid4

from verify_motion_scene_hashes import frame_request, SimulationRequest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    parser.add_argument("transforms", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--api", default="http://127.0.0.1:8003")
    parser.add_argument("--frame", type=int, default=20)
    parser.add_argument("--quality", choices=("preview", "refined"), default="refined")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Refusing to overwrite prior evidence")
    raw = args.project.read_bytes()
    transforms = json.loads(args.transforms.read_text())
    if sha256(raw).hexdigest() != transforms["projectSha256"]:
        parser.error("Transforms do not belong to this project")
    project = json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
    if project["sensors"]:
        parser.error("This fixture check expects the sensor-free Periphery project")
    poses = next(row for row in transforms["frames"] if row["frame"] == args.frame)
    scene = frame_request(project, poses["transforms"], args.quality)
    scene["sensors"] = [{"id": f"validation-probe-{i}", "name": f"Virtual validation probe {i}", "position": position,
        "rotation": [20, 30, 40], "sensing_offset": [0, 0, 0]}
        for i, position in enumerate(([0, 0, 10], [-10, 0, -3]))]
    run = f"cpu-endpoint-validation-{uuid4()}"
    scene["request_context"] = {"client_id": run, "run_id": run,
        "sequence": 1, "purpose": "validation"}
    scene = SimulationRequest(**scene).model_dump()
    with urlopen(f"{args.api}/api/health", timeout=5) as response:
        health = json.load(response)
    assert health.get("nonlinear_cpu") and health.get("nonlinear_engine") == "quadrature", health
    request = Request(f"{args.api}/api/simulate", data=json.dumps(scene).encode(),
        headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(request, timeout=3600) as response:
        result = json.load(response)
    assert len(result["sensor_fields"]) == 2
    for field in result["sensor_fields"].values():
        assert all(math.isfinite(v) for v in field["global"] + field["local"])
    evidence = {"scope": "Strict material coverage and virtual observer API check; not force/bench qualification",
        "projectSha256": transforms["projectSha256"], "frame": args.frame,
        "quality": args.quality, "request": scene, "response": result}
    with args.output.open("x", encoding="utf-8") as file:
        json.dump(evidence, file, indent=2, allow_nan=False)
    print(json.dumps({"output": str(args.output), "frame": args.frame,
        "quality": args.quality, "finiteVirtualObservers": 2,
        "materialSolver": result["material_solver"]}))
