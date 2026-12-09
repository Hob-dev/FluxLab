"""Independent equation/input checks; these do NOT execute or qualify Warp."""
import sys
import unittest
from pathlib import Path
from math import factorial
import numpy as np
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from tools.warp_solver.materials import BHTable, MU0, aisi1008, linear
from tools.warp_solver.mesh import TetMesh, cube_fixture, tetrahedron_rule
from tools.warp_solver.reference import assemble, solve, sphere_source_h
from tools.warp_solver.solver import solve_warp


class MaterialTests(unittest.TestCase):
    def test_no_unpublished_extrapolation_or_invalid_tables(self):
        for h, b in (([0, 1, 1], [0, 1, 2]), ([0, 1], [0, -1]), ([0, np.nan], [0, 1])):
            with self.assertRaises(ValueError):
                BHTable(h, b, "bad", "test", "test")
        table = aisi1008()
        self.assertFalse(table.measured)
        self.assertFalse(table.h.flags.writeable)
        with self.assertRaises(ValueError):
            table.evaluate([[0, 0, table.h[-1] * 1.001]])
        with self.assertRaises(ValueError):
            linear(.9)

    def test_source_curve_matches_existing_one_tesla_secant(self):
        table = aisi1008()
        h = 1 / (MU0 * 2082.436333783092)
        j, _ = table.evaluate([0, 0, h])
        self.assertAlmostEqual(j[2] + MU0*h, 1, delta=3e-6)

    def test_zero_field_and_signed_rotational_response(self):
        table = aisi1008()
        j, differential = table.evaluate([0, 0, 0])
        np.testing.assert_array_equal(j, [0, 0, 0])
        np.testing.assert_allclose(differential, np.eye(3) * table.j[1] / table.h[1], atol=1e-16)
        rotation = Rotation.from_euler("xyz", [37, -22, 91], degrees=True).as_matrix()
        field = np.array([52., -200., 321.])
        j, d = table.evaluate(field)
        rotated_j, rotated_d = table.evaluate(rotation @ field)
        np.testing.assert_allclose(rotated_j, rotation @ j, rtol=1e-12, atol=1e-12)
        np.testing.assert_allclose(rotated_d, rotation @ d @ rotation.T, rtol=1e-12, atol=1e-12)
        np.testing.assert_allclose(table.evaluate(-field)[0], -j, atol=1e-12)

    def test_material_tangent_matches_finite_difference(self):
        table = aisi1008()
        field = np.array([52., -200., 321.])
        _, tangent = table.evaluate(field)
        step = .001
        numerical = np.column_stack([(table.evaluate(field + np.eye(3)[i]*step)[0] -
            table.evaluate(field - np.eye(3)[i]*step)[0])/(2*step) for i in range(3)])
        np.testing.assert_allclose(tangent, numerical, rtol=1e-7, atol=1e-10)
        self.assertGreaterEqual(np.linalg.eigvalsh(tangent).min(), 0)


class EquationTests(unittest.TestCase):
    def test_affine_gradient_volume_and_invalid_mesh(self):
        mesh = cube_fixture()
        np.testing.assert_allclose(mesh.volumes.sum(), .02**3, rtol=1e-14)
        np.testing.assert_allclose(np.einsum("eik,eij->ekj", mesh.vertices[mesh.cells], mesh.gradients),
            np.broadcast_to(np.eye(3), (len(mesh.cells), 3, 3)), atol=1e-14)
        with self.assertRaises(ValueError):
            TetMesh(mesh.vertices, np.vstack([mesh.cells, mesh.cells[0]]), np.ones(len(mesh.cells)+1))
        with self.assertRaises(ValueError):
            TetMesh(mesh.vertices, mesh.cells, np.full(len(mesh.cells), .5))
        with self.assertRaises(ValueError):
            TetMesh(mesh.vertices, mesh.cells.astype(np.int64) + 2**32, mesh.steel)

    def test_positive_quadrature_moments(self):
        for order in (1, 2, 3):
            coordinates, weights = tetrahedron_rule(order)
            self.assertTrue(np.all(weights > 0))
            np.testing.assert_allclose(coordinates.sum(axis=1), 1, atol=1e-15)
            for x in range(order+1):
                for y in range(order+1-x):
                    for z in range(order+1-x-y):
                        actual = weights @ (coordinates[:, 1]**x * coordinates[:, 2]**y * coordinates[:, 3]**z)
                        exact = 6*factorial(x)*factorial(y)*factorial(z)/factorial(x+y+z+3)
                        self.assertAlmostEqual(actual, exact, delta=1e-14)

    def test_discrete_energy_gradient_and_jacobian_are_consistent(self):
        mesh, table = cube_fixture(), aisi1008()
        source = np.broadcast_to([100., 200., 350.], mesh.centers.shape)
        phi = np.zeros(len(mesh.vertices))
        phi[-1] = .01
        residual, matrix, _, _, _ = assemble(mesh, table, source, phi)
        # Five-point differentiation avoids subtractive cancellation from a
        # 1e-6 two-point energy difference without loosening either tolerance.
        step = 1e-4
        for node in range(len(phi)):
            delta = np.eye(len(phi))[node] * step
            plus = assemble(mesh, table, source, phi + delta)
            minus = assemble(mesh, table, source, phi - delta)
            plus2 = assemble(mesh, table, source, phi + 2*delta)
            minus2 = assemble(mesh, table, source, phi - 2*delta)
            self.assertAlmostEqual((-plus2[4]+8*plus[4]-8*minus[4]+minus2[4])/(12*step), residual[node], delta=2e-8)
            np.testing.assert_allclose((-plus2[0]+8*plus[0]-8*minus[0]+minus2[0])/(12*step), matrix[:, node].toarray().ravel(), rtol=1e-7, atol=1e-8)

    def test_mu_one_adds_no_induced_field(self):
        mesh = cube_fixture()
        source = sphere_source_h(mesh.centers, [[.03, 0, 0]], [.002], [[0, 0, 1.195]])
        result = solve(mesh, linear(), source)
        np.testing.assert_array_equal(result["j"], np.zeros_like(source[:, None, :]))
        np.testing.assert_array_equal(result["phi"], np.zeros(len(mesh.vertices)))
        np.testing.assert_array_equal(result["h"], source[:, None, :])

    def test_fixed_polarization_is_a_separate_source_not_soft_saturation(self):
        mesh = cube_fixture(order=2)
        mesh.steel[:] = 0
        fixed_j = np.zeros_like(mesh.centers)
        fixed_j[mesh.centers[:, 0] > 0, 2] = 1.195
        result = solve(mesh, linear(), np.zeros_like(mesh.centers), fixed_j=fixed_j)
        self.assertGreater(np.max(np.abs(result["phi"])), 0)
        np.testing.assert_array_equal(result["j"], np.zeros_like(result["j"]))
        phi = result["phi"].copy()
        node = np.flatnonzero(~mesh.dof_boundary)[0]
        phi[node] += .001
        # This mu_r=1 functional is exactly quadratic, so a larger central
        # difference has no truncation error and avoids cancellation near its
        # stationary point. Keep the existing absolute derivative tolerance.
        delta = np.eye(len(phi))[node] * 1e-3
        energy_plus = assemble(mesh, linear(), np.zeros_like(mesh.centers), phi+delta, fixed_j)[4]
        energy_minus = assemble(mesh, linear(), np.zeros_like(mesh.centers), phi-delta, fixed_j)[4]
        residual = assemble(mesh, linear(), np.zeros_like(mesh.centers), phi, fixed_j)[0]
        self.assertAlmostEqual((energy_plus-energy_minus)/2e-3, residual[node], delta=2e-8)
        mesh.steel[:] = 1
        with self.assertRaisesRegex(ValueError, "overlap"):
            assemble(mesh, linear(), np.zeros_like(mesh.centers), phi, fixed_j)

    def test_quadratic_basis_partition_and_affine_reproduction(self):
        mesh = cube_fixture(order=2)
        np.testing.assert_allclose(mesh.q_gradients.sum(axis=2), 0, atol=1e-12)
        gradient = np.array([2., -3., 5.])
        phi = mesh.dof_positions @ gradient + .1
        actual = np.einsum("ei,eqij->eqj", phi[mesh.dof_cells], mesh.q_gradients)
        np.testing.assert_allclose(actual, np.broadcast_to(gradient, actual.shape), atol=1e-12)
        self.assertEqual(mesh.dof_cells.shape[1], 10)
        np.testing.assert_allclose(mesh.q_volumes.sum(axis=1), mesh.volumes, atol=1e-20)

    def test_quadratic_nonlinear_equilibrium_and_energy_derivative(self):
        mesh, table = cube_fixture(order=2), aisi1008()
        source = sphere_source_h(mesh.q_points.reshape(-1, 3), [[.04, 0, 0]], [.002], [[0, 0, 1.195]]).reshape(mesh.q_points.shape)
        result = solve(mesh, table, source)
        self.assertLess(result["residuals"][-1], max(1e-14, result["residuals"][0]*1e-9))
        self.assertGreater(np.max(np.abs(result["phi"])), 0)
        np.testing.assert_array_equal(result["phi"][mesh.dof_boundary], 0)
        phi = result["phi"].copy()
        node = np.flatnonzero(~mesh.dof_boundary)[0]
        phi[node] += .003
        residual, matrix, _, _, _ = assemble(mesh, table, source, phi)
        delta = np.zeros(len(phi))
        delta[node] = 1e-5
        plus, minus = assemble(mesh, table, source, phi+delta), assemble(mesh, table, source, phi-delta)
        self.assertAlmostEqual((plus[4]-minus[4])/2e-5, residual[node], delta=2e-8)
        np.testing.assert_allclose((plus[0]-minus[0])/2e-5, matrix[:, node].toarray().ravel(), rtol=1e-6, atol=1e-8)

    def test_permanent_source_rotates_and_translates_without_axis_changes(self):
        rotation = Rotation.from_euler("xyz", [73, -31, 18], degrees=True).as_matrix()
        shift = np.array([.13, -.2, .4])
        points = np.array([[.01, .02, -.003], [-.02, .002, .015]])
        centers = np.array([[.002, .004, .006]])
        polarization = np.array([[.3, -.7, 1.1]])
        field = sphere_source_h(points, centers, [.002], polarization)
        moved = sphere_source_h(points @ rotation.T + shift, centers @ rotation.T + shift, [.002], polarization @ rotation.T)
        np.testing.assert_allclose(moved, field @ rotation.T, rtol=1e-12, atol=1e-12)

    def test_assembly_rigid_covariance(self):
        mesh, table = cube_fixture(), aisi1008()
        phi = np.linspace(0, .01, len(mesh.vertices))
        source = np.broadcast_to([100., 200., 350.], mesh.centers.shape)
        rotation = Rotation.from_euler("xyz", [31, -57, 12], degrees=True).as_matrix()
        moved = TetMesh(mesh.vertices @ rotation.T + [.1, -.2, .3], mesh.cells, mesh.steel)
        first = assemble(mesh, table, source, phi)
        second = assemble(moved, table, source @ rotation.T, phi)
        np.testing.assert_allclose(first[0], second[0], rtol=1e-11, atol=1e-12)
        np.testing.assert_allclose(first[1].toarray(), second[1].toarray(), rtol=1e-11, atol=1e-12)
        np.testing.assert_allclose(first[3] @ rotation.T, second[3], rtol=1e-11, atol=1e-12)

    def test_permanent_sphere_exact_axis_and_superposition(self):
        radius, br = .002, 1.195
        points = np.array([[0, 0, 0], [0, 0, radius*2], [radius*2, 0, 0]])
        h = sphere_source_h(points, [[0, 0, 0]], [radius], [[0, 0, br]])
        np.testing.assert_allclose(MU0*h, [[0, 0, -br/3], [0, 0, br/12], [0, 0, -br/24]], atol=1e-14)
        doubled = sphere_source_h(points, [[0, 0, 0]]*2, [radius]*2, [[0, 0, br]]*2)
        np.testing.assert_allclose(doubled, 2*h, atol=1e-12)

    def test_runtime_is_opt_in_before_any_warp_import(self):
        with self.assertRaisesRegex(RuntimeError, "explicit opt-in"):
            solve_warp(None, None, None)
        self.assertNotIn("warp", sys.modules)


if __name__ == "__main__":
    unittest.main(verbosity=2)
