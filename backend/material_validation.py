from __future__ import annotations

from dataclasses import asdict, dataclass
from functools import lru_cache
from math import sqrt

import magpylib as magpy
import numpy as np
from magpylib_material_response import disable_logging, get_dataset
from magpylib_material_response.demag import apply_demag
from magpylib_material_response.meshing import mesh_all


disable_logging()


@dataclass(frozen=True)
class AnsysReferenceMetrics:
    target_elements_per_body: int
    actual_cells: int
    relative_rmse: float
    maximum_absolute_error_t: float


def _reference_scene():
    hard = magpy.magnet.Cuboid(
        polarization=(0, 0, 1),
        dimension=(0.001, 0.001, 0.002),
        position=(0, 0, 0.0005),
    )
    hard.susceptibility = 0.5
    soft = magpy.magnet.Cuboid(
        polarization=(0, 0, 0),
        dimension=(0.001, 0.001, 0.001),
        position=(0.0015, 0, 0),
    )
    soft.rotate_from_angax(45, "y")
    soft.susceptibility = 3999
    sensors = [
        magpy.Sensor(position=np.linspace((-0.004, 0, z), (0.006, 0, z), 1001))
        for z in (-0.001, -0.003, -0.005)
    ]
    return magpy.Collection(hard, soft), sensors


def _ansys_values() -> np.ndarray:
    values = get_dataset("FEMdata_test_softmag")["results"][0]["value"]
    bx = np.asarray(values["Bx"], dtype=float).reshape(1001, 3)
    bz = np.asarray(values["Bz"], dtype=float).reshape(1001, 3)
    return np.stack((bx, bz), axis=-1)


@lru_cache(maxsize=8)
def ansys_reference_metrics(target_elements_per_body: int = 64) -> AnsysReferenceMetrics:
    collection, sensors = _reference_scene()
    meshed = mesh_all(
        collection,
        target_elems=target_elements_per_body,
        per_child_elems=True,
        min_elems=1,
    )
    solved = apply_demag(meshed, min_log_time=0.05)
    calculated = np.asarray(magpy.getB(solved, sensors), dtype=float)[:, :, [0, 2]]
    reference = _ansys_values()
    residual = calculated - reference
    rmse = sqrt(float(np.mean(residual**2)))
    reference_rms = sqrt(float(np.mean(reference**2)))
    return AnsysReferenceMetrics(
        target_elements_per_body=target_elements_per_body,
        actual_cells=len(solved.sources_all),
        relative_rmse=rmse / reference_rms,
        maximum_absolute_error_t=float(np.max(np.abs(residual))),
    )


def validation_report(targets=(8, 32, 64, 128)) -> list[dict[str, float | int]]:
    return [asdict(ansys_reference_metrics(target)) for target in targets]


if __name__ == "__main__":
    for result in validation_report():
        print(result)
