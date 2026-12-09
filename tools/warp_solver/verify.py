"""Read-only, CPU-reference sphere study. No import or execution of Warp."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
from time import perf_counter
import numpy as np
from scipy.optimize import brentq
from .materials import MU0, aisi1008
from .mesh import sphere_fixture
from .reference import solve


def run(surface_h_mm, domain_radii, applied_t, field_order=1, quadrature_order=None):
    table = aisi1008()
    mesh = sphere_fixture(surface_h=surface_h_mm / 1000, domain_radii=domain_radii, order=field_order, quadrature_order=quadrature_order)
    steel = mesh.steel == 1
    volume = mesh.volumes[steel].sum()
    expected = brentq(lambda j: float(table.evaluate([0, 0, max(0., applied_t - j/3) / MU0])[0][2]) - j,
        0., 3*applied_t)
    started = perf_counter()
    solution = solve(mesh, table, np.broadcast_to([0, 0, applied_t/MU0], mesh.centers.shape))
    mean = np.sum(solution["j"][steel] * mesh.q_volumes[steel, :, None], axis=(0, 1)) / volume
    relative_error = float(np.linalg.norm(mean - [0, 0, expected]) / expected)
    return {"backend": "independent_numpy_scipy_reference", "warpExecuted": False, "gpuExecuted": False,
        "physicalValidation": "pending", "sourceMaterial": table.source, "sourceCondition": table.condition,
        "surfaceHMillimetres": surface_h_mm, "domainRadii": domain_radii, "appliedT": applied_t, "fieldOrder": field_order,
        "quadraturePointsPerCell": mesh.q_volumes.shape[1],
        "cells": len(mesh.cells), "nodes": len(mesh.vertices), "degreesOfFreedom": len(mesh.dof_positions),
        "steelVolumeRelativeError": float(abs(volume/(4*np.pi*.005**3/3)-1)),
        "expectedPolarizationT": expected, "volumeMeanPolarizationT": mean.tolist(), "relativeError": relative_error,
        "nonlinearResiduals": solution["residuals"], "solveSeconds": perf_counter()-started,
        "singleSphereOnePercentGate": "pass" if relative_error <= .01 else "fail",
        "qualified": False, "note": "One sphere check is not CAD/force qualification; faceted geometry, quadrature/mesh/domain convergence and Warp runtime remain to be tested"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--surface-h-mm", type=float, default=1.5)
    parser.add_argument("--domain-radii", type=float, default=8.)
    parser.add_argument("--applied-t", type=float, default=.05)
    parser.add_argument("--field-order", type=int, choices=(1, 2), default=2)
    parser.add_argument("--quadrature-order", type=int, choices=(1, 2, 3))
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Use a new filename; prior successful and failed reports must be retained")
    if not 0 < args.applied_t <= .1:
        parser.error("This initial sphere study supports 0 < applied <= 0.1 T; continuation is not implemented")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    started = perf_counter()
    try:
        result = run(args.surface_h_mm, args.domain_radii, args.applied_t, args.field_order, args.quadrature_order)
    except Exception as error:
        result = {"status": "failed", "warpExecuted": False, "gpuExecuted": False, "qualified": False,
            "exception": type(error).__name__, "message": str(error), "wallSeconds": perf_counter()-started}
    with args.output.open("x", encoding="utf-8") as handle:
        json.dump(result, handle, indent=2, allow_nan=False)
        handle.write("\n")
    print(json.dumps(result, indent=2, allow_nan=False))
    return 0 if result.get("singleSphereOnePercentGate") == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
