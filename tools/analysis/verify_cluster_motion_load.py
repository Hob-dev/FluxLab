"""Exercise /api/simulate implementation on real exported poses, one key at a time.

Use the normal API .venv with FLUXLAB_NONLINEAR_CPU=1 and FLUXLAB_FEM_ENGINE=quadrature.
Outputs JSON lines (one per successful frame); never changes a project.
"""
import argparse
import gzip
import hashlib
import json
from math import hypot
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.main import SimulationRequest, simulate
from backend.nonlinear_client import cpu_worker


def single_key_samples(project, normalized, target, frames):
    raw = project.read_bytes()
    model = json.loads(gzip.decompress(raw))
    exported = json.loads(normalized.read_text())
    assert hashlib.sha256(raw).hexdigest() == exported["projectSha256"]
    h = model["motion"]["targets"][target]["hinge"]
    start = exported["scenes"]["preview-1"]
    for n in frames:
        pose = exported["scenes"][f"preview-{n}"]
        # Structural lever is render-only. All other magnetic sources remain at rest.
        scene = {**start, "cad_bodies": [next(b for b in pose["cad_bodies"] if b["id"] == target)
            if b["id"] == target else b for b in start["cad_bodies"]]}
        t = (n-1)/(model["motion"]["steps"]-1)
        slide = h.get("seatingTranslation", [0., 0., 0.])
        seated = hypot(*slide) > 1e-9
        seat = max(0, min(1, (t-.8)/.2)) if seated else 0.
        seat = seat*seat*(3-2*seat)
        pivot = [v+s*seat for v,s in zip(h["pivot"], slide, strict=True)]
        result = simulate(SimulationRequest(**{**scene, "motion_load": {"target_id": target,
            "pivot_mm": pivot, "axis": h["axis"]}}))
        angular = min(1., t/.8)
        angle = h["angleDeg"]*(angular**2*(3-2*angular) if seated else t)
        torque = result["motion_load"]["axis_torque_nmm"]
        yield {"frame": n, "singleKey": True, "progress":t, "angle_deg":angle,
               "phase":"seating" if seat>0 else "rotation",
               "restoring_nmm":None if seat>0 or h["angleDeg"] == 0 else (-1 if h["angleDeg"]>0 else 1)*torque,
               **result["motion_load"],"material":result["material_solver"]["qualification"]}


def run(project, normalized, target, frames):
    for sample in single_key_samples(project, normalized, target, frames):
        print(json.dumps(sample, allow_nan=False), flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("project", type=Path)
    p.add_argument("normalized", type=Path)
    p.add_argument("--target", default="cad-magnet-w")
    p.add_argument("--frames", nargs="+", type=int, default=[1,10,20])
    args = p.parse_args()
    try:
        run(args.project, args.normalized, args.target, args.frames)
    finally:
        cpu_worker.close()
