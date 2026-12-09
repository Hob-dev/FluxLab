"""CPU-only accuracy controls for exact batching, forcing and solution transfer."""
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
import numpy as np
import magpylib as magpy
import ngsolve as ng
from magpylib_material_response import UniformField, disable_logging
from scipy.optimize import brentq

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.fem_optimizations import MaterialBatches, inner_forcing, operator_consistency_error
from backend.nonlinear_materials import aisi1008_curve
from backend.quadrature_fem import solve_quadrature, constitutive, constitutive_energy
from backend.quadrature_reference import solve_quadrature as reference_solve


class ArrayFunction:
    def __init__(self, size):
        self.array = np.zeros(size)
        self.vec = self
    def FV(self):
        return self
    def NumPy(self):
        return self.array


class OptimizationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        disable_logging()
        ng.SetNumThreads(1)

    def fixture(self):
        plate = magpy.magnet.Cuboid(dimension=(.004,.004,.001), polarization=(0,0,0))
        plate.susceptibility = aisi1008_curve()
        magnet = magpy.magnet.Cylinder(dimension=(.002,.0015), position=(.0007,.0002,.0017), polarization=(0,0,1.195))
        return plate, magnet

    def test_cross_mesh_gradient_projection_of_polynomial(self):
        from netgen.occ import unit_cube
        coarse = ng.Mesh(unit_cube.GenerateMesh(maxh=.6))
        fine = ng.Mesh(unit_cube.GenerateMesh(maxh=.4))
        source = ng.GridFunction(ng.H1(coarse,order=2))
        source.Set(ng.x+2*ng.y*ng.y-3*ng.z)
        exact_gradient = ng.CF((1,4*ng.y,-3))
        difference = ng.grad(source)-exact_gradient
        error = ng.Integrate(ng.InnerProduct(difference,difference),fine)
        self.assertLess(error,1e-20)

    def test_optimized_nonlinear_sphere_independent_analytic_control(self):
        curve = aisi1008_curve()
        for applied in (.05, .5, .9):
            with self.subTest(applied=applied):
                sphere = magpy.magnet.Sphere(diameter=.01, polarization=(0,0,0))
                sphere.susceptibility = curve
                expected = brentq(lambda j: float(curve.polarization(max(0.,applied-j/3)/magpy.mu_0))-j,0,3*applied)
                solved = solve_quadrature(magpy.Collection(sphere, UniformField(B=(0,0,applied))),
                    order=4,maxh=.002,edge_layers=0,solver_tol=1e-10,nonlinear_tol=1e-11,
                    optimize_material=True,adaptive_inner=True,check_jacobian=True)
                actual = magpy.getJ(solved,[0,0,0])
                np.testing.assert_allclose(actual,[0,0,expected],rtol=0,atol=expected*.01)
                self.assertLess(solved.jacobian_relative_error,1e-4)
                self.assertEqual(solved.volume_diagnostics()[0]["outside_curve_fraction"],0.)
                print({"optimizedSphereAppliedT":applied,"expectedJT":expected,
                    "actualJT":actual.tolist()},flush=True)

    def test_forcing_bounds_and_terminal_fixed_precision(self):
        for history in ([1.], [1.,.7], [1.,.01], [1.,1e-5], [0.]):
            value = inner_forcing(history, 1e-8, 1e-8)
            self.assertGreaterEqual(value, 1e-8)
            self.assertLessEqual(value, .1)
        self.assertEqual(inner_forcing([1.,1e-5], 1e-8, 1e-8), 1e-8)

    def test_linear_material_uses_fixed_inner_precision(self):
        plate, magnet = self.fixture()
        plate.susceptibility = 3.
        actual = solve_quadrature(plate,order=2,maxh=.001,edge_layers=0,permanent_sources=[magnet],
            optimize_material=True,adaptive_inner=True,solver_tol=1e-10,nonlinear_tol=1e-11)
        reference = reference_solve(plate,order=2,prepared_model=actual._model,
            permanent_sources=[magnet],solver_tol=1e-10,nonlinear_tol=1e-11)
        points = np.array([[.001,0,0],[0,0,.003],[.002,0,.002]])
        np.testing.assert_allclose(magpy.getB(actual,points),magpy.getB(reference,points),rtol=1e-10,atol=1e-12)
        self.assertFalse(actual.optimization_diagnostics["adaptive_inner"])
        self.assertTrue(actual.optimization_diagnostics["adaptive_inner_requested"])
        self.assertLessEqual(len(actual.optimization_diagnostics["linear_iterations"]),2)

    def test_exact_batches_mixed_materials_zero_and_saturation_tail(self):
        q = np.random.default_rng(27).normal(size=(1001,3))*.03
        q[0] = 0
        q[1] = [2.,0,0]
        q[2] = [2.,0,0]
        parts = [SimpleNamespace(curve=aisi1008_curve(), polarization=np.array([.01,-.02,.03])),
            SimpleNamespace(curve=None, chi=np.diag([2.,3.,4.]), polarization=np.zeros(3))]
        owners = np.arange(len(q)) % 2
        j = [ArrayFunction(len(q)) for _ in range(3)]
        d = [ArrayFunction(len(q)) for _ in range(9)]
        e = ArrayFunction(len(q))
        calls = []
        def gradient(points):
            calls.append(len(points))
            return points
        batches = MaterialBatches(parts, gradient, q, owners, j, d, e,
            constitutive, constitutive_energy, batch_size=256)
        batches.update(True)
        batches.update_energy()
        actual_j = np.column_stack([component.array for component in j])
        actual_d = np.column_stack([component.array for component in d]).reshape(-1,3,3)
        for i, part in enumerate(parts):
            mask = owners == i
            expected_j, expected_d = constitutive(part, q[mask])
            np.testing.assert_allclose(actual_j[mask], expected_j, rtol=1e-14, atol=1e-14)
            np.testing.assert_allclose(actual_d[mask], expected_d, rtol=1e-14, atol=1e-14)
            np.testing.assert_allclose(e.array[mask], constitutive_energy(part,q[mask]), rtol=1e-14, atol=1e-14)
        self.assertEqual(len(calls),1)
        self.assertEqual(batches.gradient_calls,1)
        batches.update(True)
        self.assertEqual(len(calls),1)
        batches.invalidate()
        batches.update(True)
        self.assertEqual(len(calls),2)
        with self.assertRaises(ValueError):
            MaterialBatches(parts,gradient,q,owners,j,d,e,constitutive,constitutive_energy,batch_size=0)

    def test_nonuniform_optimized_matches_reference_and_full_jacobian(self):
        plate, magnet = self.fixture()
        reference = reference_solve(plate, order=2, maxh=.001, edge_layers=0, permanent_sources=[magnet],nonlinear_tol=1e-11)
        points = np.array([[.001,0,0],[0,0,.003],[.002,0,.002]])
        original = magpy.getB(reference, points)
        for adaptive in (False, True):
            optimized = solve_quadrature(plate, order=2, prepared_model=reference._model,
                permanent_sources=[magnet], optimize_material=True, adaptive_inner=adaptive,
                material_batch_size=256, check_jacobian=True,nonlinear_tol=1e-11)
            print({"adaptive":adaptive,"referenceResiduals":reference.nonlinear_residuals,
                "optimizedResiduals":optimized.nonlinear_residuals,
                "maximumFieldDifferenceT":float(np.abs(magpy.getB(optimized,points)-original).max())},flush=True)
            np.testing.assert_allclose(magpy.getB(optimized,points),original,rtol=1e-10,atol=1e-12)
            self.assertLess(optimized.jacobian_relative_error,1e-4)
            self.assertLess(max(optimized.optimization_diagnostics["operator_consistency_errors"]),1e-5)
            self.assertTrue(optimized.nonlinear_converged)
        np.testing.assert_allclose(magpy.getB(reference,points),original,rtol=0,atol=1e-14)

    def test_cross_mesh_order_and_pose_transfer_matches_fresh(self):
        plate, magnet = self.fixture()
        coarse = solve_quadrature(plate,order=2,maxh=.0015,edge_layers=0,permanent_sources=[magnet],
            optimize_material=True,adaptive_inner=True)
        points = np.array([[.001,0,0],[0,0,.003],[.002,0,.002]])
        before = magpy.getB(coarse,points)
        moved = magnet.copy(position=(.00075,.0002,.0017))
        fine = solve_quadrature(plate,order=3,maxh=.001,edge_layers=0,permanent_sources=[moved],
            initial_solution=coarse,solution_transfer=True,optimize_material=True,adaptive_inner=True,nonlinear_tol=1e-11)
        fresh = reference_solve(plate,order=3,prepared_model=fine._model,permanent_sources=[moved],nonlinear_tol=1e-11)
        np.testing.assert_allclose(magpy.getB(fine,points),magpy.getB(fresh,points),rtol=1e-10,atol=1e-12)
        np.testing.assert_allclose(magpy.getB(coarse,points),before,rtol=0,atol=1e-14)
        self.assertTrue(fine.optimization_diagnostics["transfer_attempted"])
        diagnostics = fine.optimization_diagnostics
        self.assertTrue(diagnostics["solution_transferred"])
        self.assertTrue(not diagnostics["solution_transferred"] or
            diagnostics["transfer_initial_residual"] < diagnostics["cold_initial_residual"] and
            diagnostics["transfer_initial_energy"] < diagnostics["cold_initial_energy"])
        print({"transferResiduals":fine.nonlinear_residuals,"freshResiduals":fresh.nonlinear_residuals,
            "transferSeconds":fine.seconds,"freshSeconds":fresh.seconds},flush=True)

    def test_uncondensed_inexact_operator_guard(self):
        plate, magnet = self.fixture()
        fine = solve_quadrature(plate,order=2,maxh=.001,edge_layers=0,permanent_sources=[magnet],
            optimize_material=True,adaptive_inner=True,static_condensation=False,check_jacobian=True)
        self.assertLess(max(fine.optimization_diagnostics["operator_consistency_errors"]),1e-5)
        self.assertTrue(fine.nonlinear_converged)

    def test_both_transfer_methods_converge_when_guard_is_explicitly_disabled(self):
        plate, magnet = self.fixture()
        coarse = solve_quadrature(plate,order=2,maxh=.0015,edge_layers=0,permanent_sources=[magnet],
            optimize_material=True,adaptive_inner=True,nonlinear_tol=1e-11)
        points = np.array([[.001,0,0],[0,0,.003],[.002,0,.002]])
        original = magpy.getB(coarse,points)
        for method in ("interpolate","h1"):
            with self.subTest(method=method):
                fine = solve_quadrature(plate,order=3,maxh=.001,edge_layers=0,permanent_sources=[magnet],
                    initial_solution=coarse,solution_transfer=True,transfer_method=method,guard_transfer=False,
                    optimize_material=True,adaptive_inner=True,nonlinear_tol=1e-11)
                fresh = reference_solve(plate,order=3,prepared_model=fine._model,
                    permanent_sources=[magnet],nonlinear_tol=1e-11)
                np.testing.assert_allclose(magpy.getB(fine,points),magpy.getB(fresh,points),rtol=1e-10,atol=1e-12)
                np.testing.assert_allclose(magpy.getB(coarse,points),original,rtol=0,atol=1e-14)
                self.assertTrue(fine.optimization_diagnostics["solution_transferred"])

    def test_operator_consistency_gate_is_independent_of_forcing(self):
        # Do not re-enable the known-unsafe native SIMD adapter just to test a
        # failure. Inject a discrepancy into the same independent numeric guard.
        with self.assertRaisesRegex(RuntimeError,"assembled/operator consistency"):
            operator_consistency_error(np.array([1.,.542939]),np.array([1.,0.]),1.)
        self.assertLess(operator_consistency_error(np.array([1.,1e-9]),np.array([1.,0.]),1.),1e-5)


if __name__ == "__main__":
    unittest.main(verbosity=2)
