"""Opt-in offline Warp prototype. Not imported or enabled by the live app.

Runtime execution has not been verified. Importing this module does not import
Warp. Callers must explicitly opt in before any native runtime initialization.
"""
from __future__ import annotations
import math
import numpy as np


def solve_warp(mesh, table, source_h, *, fixed_j=None, allow_runtime=False, device="cpu", maximum_iterations=40, tolerance=1e-9):
    if not allow_runtime:
        raise RuntimeError("Warp execution requires explicit opt-in; the Windows runtime probes CUDA even for CPU work")
    if device != "cpu" and not device.startswith("cuda:"):
        raise ValueError("An explicit CPU or CUDA ordinal is required")
    if not 1 <= maximum_iterations <= 100 or not 0 < tolerance < 1:
        raise ValueError("Invalid nonlinear controls")
    source_h = np.asarray(source_h, dtype=np.float64)
    if source_h.shape == mesh.centers.shape:
        source_h = np.broadcast_to(source_h[:, None, :], mesh.q_points.shape).copy()
    if source_h.shape != mesh.q_points.shape or not np.all(np.isfinite(source_h)):
        raise ValueError("Require finite cell-source H in A/m")
    from .mesh import fixed_polarization
    fixed_j = fixed_polarization(mesh, fixed_j)
    # No import or native initialization before the opt-in gate above.
    import warp as wp
    from warp.optim.linear import LinearOperator, cg
    from warp.utils import array_inner
    from . import kernels as k
    if wp.__version__ != "1.19.0":
        raise RuntimeError("Prototype is pinned to Warp 1.19.0")
    wp.init()
    with wp.ScopedDevice(device):
        cells = wp.array(mesh.dof_cells, dtype=int)
        gradients = wp.array(mesh.q_gradients, dtype=wp.vec3d)
        volumes = wp.array(mesh.q_volumes, dtype=wp.float64)
        steel = wp.array(mesh.steel, dtype=int)
        boundary = wp.array(mesh.dof_boundary.astype(np.int32), dtype=int)
        h_source = wp.array(source_h, dtype=wp.vec3d)
        j_fixed = wp.array(fixed_j, dtype=wp.vec3d)
        knots, table_j = wp.array(table.h, dtype=wp.float64), wp.array(table.j, dtype=wp.float64)
        count = len(mesh.dof_positions)
        phi, trial, step, rhs, diagonal, scratch = [wp.zeros(count, dtype=wp.float64) for _ in range(6)]
        quadrature_shape = mesh.q_volumes.shape
        h, j = [wp.zeros(quadrature_shape, dtype=wp.vec3d) for _ in range(2)]
        tensor = wp.zeros(quadrature_shape, dtype=wp.mat33d)
        invalid = wp.zeros(1, dtype=int)

        def evaluate(potential):
            rhs.zero_()
            diagonal.zero_()
            invalid.zero_()
            wp.launch(k.evaluate_cells, quadrature_shape, inputs=[cells, gradients, volumes, steel, h_source, j_fixed, potential,
                knots, table_j, h, j, tensor, rhs, diagonal, invalid])
            wp.launch(k.finish_residual, count, inputs=[boundary, rhs, diagonal])
            if invalid.numpy()[0] != 0:
                raise ValueError("Nonfinite or out-of-curve material field; trial rejected")
            return math.sqrt(float(array_inner(rhs, rhs)))

        def matvec(x, y, z, alpha, beta):
            scratch.zero_()
            wp.launch(k.jacobian_cells, quadrature_shape, inputs=[cells, gradients, volumes, tensor, boundary, x, scratch])
            wp.launch(k.combine_matvec, count, inputs=[boundary, x, y, scratch, wp.float64(alpha), wp.float64(beta), z])

        operator = LinearOperator((count, count), wp.float64, wp.get_device(device), matvec)
        history = []
        for _ in range(maximum_iterations):
            norm = evaluate(phi)
            history.append(norm)
            if not math.isfinite(norm):
                raise RuntimeError("Nonfinite nonlinear residual")
            if norm <= max(1e-14, history[0] * tolerance):
                # Transfer only final results, not field arrays on every iteration.
                return {"phi": phi.numpy(), "h": h.numpy(), "j": j.numpy(), "residuals": history,
                    "precision": "float64", "device": device, "qualified": False,
                    "fieldOrder": mesh.order, "scope": "Tetrahedral research result; CAD, force and bench qualification pending"}
            step.zero_()
            _, error, target = cg(operator, rhs, step, tol=1e-11, atol=1e-14, maxiter=4000,
                M=diagonal, use_cuda_graph=False)
            # A*step=R; subtract it below to perform Newton's update.
            if not math.isfinite(error) or error > target:
                raise RuntimeError("Inner linear solve failed its residual gate")
            accepted = False
            for exponent in range(20):
                alpha = -2.**(-exponent)
                wp.launch(k.scaled_add, count, inputs=[phi, step, wp.float64(alpha), trial])
                try:
                    trial_norm = evaluate(trial)
                except ValueError:
                    continue
                if trial_norm < norm * (1 - 1e-4 * abs(alpha)):
                    wp.copy(phi, trial)
                    accepted = True
                    break
            if not accepted:
                raise RuntimeError("Nonlinear line search failed; no qualified solution")
    raise RuntimeError("Nonlinear iteration limit reached; no qualified solution")
