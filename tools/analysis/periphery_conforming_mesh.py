"""Mesh the actual STEP steel solid; never fit its shape or permeability to force."""
import argparse
import gzip
import json
from pathlib import Path
import sys

import gmsh
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from backend.cad_import import _gmsh_session, _generate_physics_meshes


def conforming_meshes(step: Path, targets: list[int], steel_step: Path | None = None):
    with _gmsh_session():
        gmsh.model.occ.importShapes(str(step.resolve()))
        gmsh.model.occ.synchronize()
        volumes = gmsh.model.getEntities(3)
        steel, = [tag for _, tag in volumes if abs(gmsh.model.occ.getMass(3, tag) - 904.8127412287183) < .001]
        gmsh.model.occ.remove([(3, tag) for _, tag in volumes if tag != steel], recursive=True)
        gmsh.model.occ.synchronize()
        mass = gmsh.model.occ.getMass(3, steel)
        if steel_step is not None:
            if steel_step.exists():
                raise ValueError("Refusing to overwrite a steel STEP export")
            gmsh.write(str(steel_step.resolve()))
        records = []
        for target in targets:
            meshes = _generate_physics_meshes([steel], {steel: np.zeros(3)}, {steel: mass}, target)
            raw = meshes[steel]
            points = np.array(raw["vertices"])[raw["tetrahedra"]]
            six_volume = np.linalg.det(np.stack([points[:, 1] - points[:, 0], points[:, 2] - points[:, 0], points[:, 3] - points[:, 0]], axis=-1))
            mesh_volume = float(np.abs(six_volume).sum() / 6)
            record = {"target": target, "mesh": {"vertices": raw["vertices"], "tetrahedra": raw["tetrahedra"], "cellCount": raw["cell_count"]},
                "cadVolumeMm3": mass, "meshVolumeMm3": mesh_volume, "volumeErrorPercent": 100 * (mesh_volume / mass - 1),
                "minimumCellVolumeMm3": float(np.abs(six_volume).min() / 6)}
            records.append(record)
            print(json.dumps({k: v for k, v in record.items() if k != "mesh"}), flush=True)
        return records


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", type=Path)
    parser.add_argument("--targets", type=int, nargs="+", default=[300, 600, 1200])
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--steel-step", type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Choose a new output filename to preserve the previous mesh evidence")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    if args.steel_step:
        args.steel_step.parent.mkdir(parents=True, exist_ok=True)
    records = conforming_meshes(args.step, args.targets, args.steel_step)
    args.output.write_text(json.dumps({"source": str(args.step.resolve()), "meshes": records}, separators=(",", ":")), encoding="utf-8")
