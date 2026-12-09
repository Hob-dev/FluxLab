"""Read-only hardware checks plus FP64 CUDA/NGSolve correctness smoke tests.

This is not a steel-accuracy qualification. Run only in .venv-gpu-validation.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from importlib import metadata
import json
from pathlib import Path
import platform
import subprocess
from time import perf_counter

import numpy as np
import scipy.sparse as sp


def probe():
    import nvmath  # registers the pip-installed CUDA DLL locations on Windows
    import cupy as cp
    import nvmath.sparse.advanced as nvs
    import ngsolve as ng
    import ngsolve.config as config
    import ngsolve.solvers.cudss  # registers the FP64 cudss/cudss_spd inverses
    from netgen.geom2d import unit_square

    properties = cp.cuda.runtime.getDeviceProperties(0)
    name = properties["name"]
    if isinstance(name, bytes):
        name = name.decode()
    device = {"name": name, "totalMemoryBytes": int(properties["totalGlobalMem"]),
        "computeCapability": [int(properties["major"]), int(properties["minor"])],
        "cudaRuntime": int(cp.cuda.runtime.runtimeGetVersion()), "cudaDriver": int(cp.cuda.runtime.driverGetVersion())}
    print(json.dumps({"stage": "device", "device": device}), flush=True)

    A = sp.diags([-np.ones(31), np.full(32, 4.), -np.ones(31)], [-1, 0, 1], format="csr")
    exact = np.linspace(-1., 2., 32)
    b = np.asarray(A @ exact, dtype=np.float64)
    started = perf_counter()
    with nvs.DirectSolver(A, b, execution="cuda") as solver:
        solver.plan()
        solver.factorize()
        actual = np.asarray(solver.solve())
    sparse_seconds = perf_counter() - started
    relative = float(np.linalg.norm(actual - exact) / np.linalg.norm(exact))
    residual = float(np.linalg.norm(A @ actual - b) / np.linalg.norm(b))
    if relative > 1e-10 or residual > 1e-10:
        raise AssertionError(f"FP64 sparse CUDA smoke failed: {relative=}, {residual=}")

    ng.SetNumThreads(4)
    mesh = ng.Mesh(unit_square.GenerateMesh(maxh=.12))
    fes = ng.H1(mesh, order=3, dirichlet=".*")
    u, v = fes.TnT()
    a = ng.BilinearForm(fes, symmetric=True)
    a += (ng.grad(u) * ng.grad(v) + u * v) * ng.dx
    f = ng.LinearForm(fes)
    f += (ng.x + 2 * ng.y) * v * ng.dx
    cpu, gpu = ng.GridFunction(fes), ng.GridFunction(fes)
    with ng.TaskManager():
        a.Assemble()
        f.Assemble()
        start = perf_counter()
        cpu.vec.data = a.mat.Inverse(fes.FreeDofs(), inverse="sparsecholesky") * f.vec
        cpu_seconds = perf_counter() - start
        start = perf_counter()
        gpu.vec.data = a.mat.Inverse(fes.FreeDofs(), inverse="cudss_spd") * f.vec
        gpu_seconds = perf_counter() - start
    agreement = float(ng.Norm(gpu.vec - cpu.vec) / ng.Norm(cpu.vec))
    if agreement > 1e-10:
        raise AssertionError(f"NGSolve FP64 CPU/CUDA smoke failed: {agreement=}")
    print(json.dumps({"stage": "ngsolve_smoke", "ndof": fes.ndof, "relativeDifference": agreement}), flush=True)
    packages = {d.metadata["Name"]: d.version for d in metadata.distributions()}
    return {"status": "pass", "time": datetime.now(timezone.utc).isoformat(),
        "scope": "Hardware and FP64 algebra smoke only; not a steel or full FEM benchmark",
        "platform": platform.platform(), "python": platform.python_version(), "packages": packages,
        "device": device, "ngsolveCompiledCuda": bool(config.USE_CUDA),
        "cudaRoute": "nvmath/cuDSS through NGSolve SparseFactorizationInterface",
        "sparseSmoke": {"size": len(b), "relativeError": relative, "relativeResidual": residual, "coldSeconds": sparse_seconds},
        "ngsolveSmoke": {"dofs": fes.ndof, "relativeCpuGpuDifference": agreement,
            "cpuColdSeconds": cpu_seconds, "gpuColdSeconds": gpu_seconds},
        "nvidiaSmi": subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"], capture_output=True, text=True).stdout.strip()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Use a new output name to preserve prior evidence")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    try:
        result = probe()
    except ImportError as error:
        blocked = "Application Control policy" in str(error)
        result = {"status": "blocked" if blocked else "failed", "time": datetime.now(timezone.utc).isoformat(),
            "error": str(error), "exception": type(error).__name__,
            "gpuBenchmarkCompleted": False, "liveFluxLabChanged": False,
            "action": "Security policy review required; do not bypass the block" if blocked else "Inspect dependency error"}
    args.output.write_text(json.dumps(result, indent=2, allow_nan=False), encoding="utf-8")
    print(json.dumps({key: value for key, value in result.items() if key != "packages"}, allow_nan=False), flush=True)
    raise SystemExit(0 if result["status"] == "pass" else 2)
