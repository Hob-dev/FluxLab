"""Explicit isolated-env verifier; check a nonlinear sphere's exact equation."""
import unittest
import importlib

import magpylib as magpy
from magpylib_material_response import UniformField, solve_fem, disable_logging
import numpy as np
from scipy.optimize import brentq

from periphery_nonlinear_fem import aisi1008_curve


class NonlinearMaterialTests(unittest.TestCase):
    def test_quadratic_material_approximation_retains_exact_sphere(self):
        iteration = importlib.import_module("magpylib_material_response.fem._solve")
        order = iteration.CHI_ORDER
        iteration.CHI_ORDER = 2
        disable_logging()
        try:
            curve = aisi1008_curve()
            for applied in [.05, .5, .9]:
                with self.subTest(applied_t=applied):
                    sphere = magpy.magnet.Sphere(diameter=.01, polarization=(0, 0, 0))
                    sphere.susceptibility = curve
                    expected = brentq(lambda j: float(curve.polarization(max(applied - j / 3, 0) / magpy.mu_0)) - j, 0, 3 * applied)
                    solved = solve_fem(magpy.Collection(sphere, UniformField(B=(0, 0, applied))), order=4,
                        maxh=.002, edge_layers=0, solver_tol=1e-7)
                    actual = magpy.getJ(solved, (0, 0, 0))
                    print({"materialOrder": 2, "appliedT": applied, "expectedJT": expected, "actualJT": actual.tolist()}, flush=True)
                    np.testing.assert_allclose(actual, [0, 0, expected], atol=expected * .01, rtol=0)
        finally:
            iteration.CHI_ORDER = order

    def test_conservative_iteration_controls_retain_the_exact_sphere_solution(self):
        iteration = importlib.import_module("magpylib_material_response.fem._solve")
        damping, depth = iteration.DAMPING, iteration.DEPTH
        iteration.DAMPING, iteration.DEPTH = .3, 12
        try:
            curve = aisi1008_curve()
            applied = .5
            sphere = magpy.magnet.Sphere(diameter=.01, polarization=(0, 0, 0))
            sphere.susceptibility = curve
            expected = brentq(lambda j: float(curve.polarization(max(applied - j / 3, 0) / magpy.mu_0)) - j, 0, 3 * applied)
            solved = solve_fem(magpy.Collection(sphere, UniformField(B=(0, 0, applied))), order=4,
                maxh=.002, edge_layers=0, solver_tol=1e-7)
            np.testing.assert_allclose(magpy.getJ(solved, (0, 0, 0)), [0, 0, expected], atol=expected * .01, rtol=0)
        finally:
            iteration.DAMPING, iteration.DEPTH = damping, depth

    def test_source_curve_retains_the_existing_secant_value_and_published_initial_mu(self):
        curve = aisi1008_curve()
        mu_at_one_t = 2082.436333783092
        H = 1 / (magpy.mu_0 * mu_at_one_t)
        self.assertAlmostEqual(float(curve.polarization(H)), 1 - magpy.mu_0 * H, delta=1e-6)
        self.assertAlmostEqual(curve.chi0 + 1, 200, delta=.1)

    def test_nonlinear_sphere_matches_its_exact_demagnetizing_equation(self):
        disable_logging()
        curve = aisi1008_curve()
        for applied in [.05, .5, .9]:
            with self.subTest(applied_t=applied):
                sphere = magpy.magnet.Sphere(diameter=.01, polarization=(0, 0, 0))
                sphere.susceptibility = curve
                expected = brentq(lambda j: float(curve.polarization(max(applied - j / 3, 0) / magpy.mu_0)) - j, 0, 3 * applied)
                # The first order-3 / 3 mm mesh missed the 1% gate at 0.5 T
                # (1.75% axial error). Refine, retaining the original tolerance.
                solved = solve_fem(magpy.Collection(sphere, UniformField(B=(0, 0, applied))), order=4,
                    maxh=.002, edge_layers=0, solver_tol=1e-7)
                actual = magpy.getJ(solved, (0, 0, 0))
                print({"appliedT": applied, "expectedJT": expected, "actualJT": actual.tolist()}, flush=True)
                np.testing.assert_allclose(actual, [0, 0, expected], atol=expected * .01, rtol=0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
