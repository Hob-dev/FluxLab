"""Small independent NumPy/SciPy oracle, NOT the proposed GPU runtime.

The scalar correction potential satisfies H=H_source-grad(phi). With fixed
permanent polarization, the source already obeys div(B_source)=0; only the
induced material contributes to the correction. Current-free magnetostatics
therefore minimizes integral( |grad phi|^2/2 + integral_0^|H| J(h)dh / mu0 ).
"""
from __future__ import annotations
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from .materials import MU0, BHTable
from .mesh import TetMesh, fixed_polarization


def sphere_source_h(points, centers=(), radii=(), polarizations=(), uniform=(0., 0., 0.)):
    points = np.asarray(points, dtype=np.float64)
    centers = np.asarray(centers, dtype=np.float64).reshape(-1, 3)
    polarizations = np.asarray(polarizations, dtype=np.float64).reshape(-1, 3)
    radii = np.asarray(radii, dtype=np.float64)
    uniform = np.asarray(uniform, dtype=np.float64)
    if points.ndim != 2 or points.shape[1] != 3 or uniform.shape != (3,):
        raise ValueError("Require N by 3 sample positions and a uniform H vector")
    if radii.shape != (len(centers),) or len(polarizations) != len(centers) or np.any(radii <= 0):
        raise ValueError("Invalid permanent sphere arrays")
    if not all(np.all(np.isfinite(a)) for a in (points, centers, radii, polarizations, uniform)):
        raise ValueError("Source geometry and fields must be finite SI quantities")
    result = np.broadcast_to(uniform, points.shape).copy()
    for center, radius, polarization in zip(centers, radii, polarizations, strict=True):
        delta = points - center
        distance = np.linalg.norm(delta, axis=1)
        outside = distance > radius
        result[~outside] -= polarization / (3 * MU0)
        n = delta[outside] / distance[outside, None]
        result[outside] += radius**3 / (3 * MU0 * distance[outside, None]**3) * (3 * n * (n @ polarization)[:, None] - polarization)
    return result


def assemble(mesh: TetMesh, table: BHTable, source_h, phi, fixed_j=None):
    phi = np.asarray(phi, dtype=np.float64)
    source_h = np.asarray(source_h, dtype=np.float64)
    if source_h.shape == mesh.centers.shape:
        source_h = np.broadcast_to(source_h[:, None, :], mesh.q_points.shape)
    if phi.shape != (len(mesh.dof_positions),) or source_h.shape != mesh.q_points.shape:
        raise ValueError("Potential and source field must match the mesh")
    if not np.all(np.isfinite(phi)) or not np.all(np.isfinite(source_h)):
        raise ValueError("Nonfinite potential or source field")
    fixed_j = fixed_polarization(mesh, fixed_j)
    gradient = np.einsum("ei,eqij->eqj", phi[mesh.dof_cells], mesh.q_gradients)
    field = source_h - gradient
    j, differential = np.zeros_like(field), np.zeros((*field.shape[:-1], 3, 3))
    material = mesh.steel == 1
    j[material], differential[material] = table.evaluate(field[material])
    residual = np.zeros(len(phi))
    local = np.einsum("eq,eqij,eqj->ei", mesh.q_volumes, mesh.q_gradients, gradient - (j + fixed_j[:, None, :]) / MU0)
    np.add.at(residual, mesh.dof_cells.ravel(), local.ravel())
    tensor = np.eye(3) + differential / MU0
    stiffness = np.einsum("eq,eqik,eqkl,eqjl->eij", mesh.q_volumes, mesh.q_gradients, tensor, mesh.q_gradients)
    nodes_per_cell = mesh.dof_cells.shape[1]
    rows = np.repeat(mesh.dof_cells, nodes_per_cell, axis=1).ravel()
    columns = np.tile(mesh.dof_cells, (1, nodes_per_cell)).ravel()
    matrix = coo_matrix((stiffness.ravel(), (rows, columns)), shape=(len(phi), len(phi))).tocsr()
    energy = np.sum(mesh.q_volumes * .5 * np.sum(gradient**2, axis=-1))
    energy -= np.sum(mesh.q_volumes * np.einsum("ej,eqj->eq", fixed_j, gradient)) / MU0
    energy += np.sum(mesh.q_volumes[material] * table.polarization_primitive(np.linalg.norm(field[material], axis=-1)) / MU0)
    return residual, matrix, field, j, float(energy)


def solve(mesh, table, source_h, *, fixed_j=None, maximum_iterations=40, tolerance=1e-9):
    if maximum_iterations < 1 or not 0 < tolerance < 1:
        raise ValueError("Invalid iteration controls")
    free = ~mesh.dof_boundary
    phi = np.zeros(len(mesh.dof_positions))
    history = []
    for _ in range(maximum_iterations):
        residual, matrix, h, j, energy = assemble(mesh, table, source_h, phi, fixed_j)
        norm = np.linalg.norm(residual[free])
        history.append(float(norm))
        if norm <= max(1e-14, history[0] * tolerance):
            return {"phi": phi, "h": h, "j": j, "residuals": history, "energy": energy}
        step = np.zeros_like(phi)
        step[free] = spsolve(matrix[free][:, free], -residual[free])
        accepted = False
        for exponent in range(20):
            candidate = phi + step * 2.**(-exponent)
            try:
                next_residual, _, _, _, _ = assemble(mesh, table, source_h, candidate, fixed_j)
            except ValueError:
                continue  # Reject out-of-curve trial, never clamp/extrapolate.
            if np.linalg.norm(next_residual[free]) < norm * (1 - 1e-4 * 2.**(-exponent)):
                phi, accepted = candidate, True
                break
        if not accepted:
            raise RuntimeError("Nonlinear line search failed; no qualified solution")
    raise RuntimeError("Nonlinear iteration did not converge; no qualified solution")
