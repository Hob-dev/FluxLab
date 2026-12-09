"""Exact nonlinear-sphere controls for the alternative CPU formulation."""
import unittest
from unittest.mock import patch
import numpy as np
import magpylib as magpy
import ngsolve as ng
from magpylib_material_response import UniformField, disable_logging
from scipy.optimize import brentq
from energy_fem import solve_energy
from backend.nonlinear_fem import analytical_field
from periphery_nonlinear_fem import aisi1008_curve


class EnergyFemTests(unittest.TestCase):
    def test_internal_sparse_cholesky_matches_cg(self):
        disable_logging()
        ng.SetNumThreads(1)
        sphere = magpy.magnet.Sphere(diameter=.01, polarization=(0,0,0))
        sphere.susceptibility = 1000.
        collection = magpy.Collection(sphere, UniformField(B=(0,0,.05)))
        cg = solve_energy(collection, order=4, maxh=.002, edge_layers=0, permanent_sources=[])
        direct = solve_energy(collection, order=4, maxh=.002, edge_layers=0, permanent_sources=[],
            prepared_model=cg._model, linear_method="sparsecholesky")
        points = np.array([[0,0,0], [.002,.001,0], [.008,.002,.003]])
        np.testing.assert_allclose(magpy.getB(direct, points), magpy.getB(cg, points), rtol=1e-7, atol=1e-9)
        expected = .05*1000/(1+1000/3)
        np.testing.assert_allclose(magpy.getJ(direct, [0,0,0]), [0,0,expected], atol=expected*.01, rtol=0)
        print({"cgSeconds": cg.seconds, "sparseSeconds": direct.seconds}, flush=True)

    def test_triangle_source_batches_preserve_exact_field_math(self):
        vertices = np.array([[-1,-1,-1], [1,-1,-1], [1,1,-1], [-1,1,-1],
            [-1,-1,1], [1,-1,1], [1,1,1], [-1,1,1]])*.001
        faces = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],
            [1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]]
        magnet = magpy.magnet.TriangularMesh(vertices=vertices, faces=faces, polarization=(0,0,1.195))
        points = np.random.default_rng(34).normal(size=(77,3))*.002+[.005,.004,.006]
        getter = magpy.getB
        expected = getter(magnet, points)
        with patch("backend.nonlinear_fem.magpy.getB", wraps=getter) as sampled:
            actual = analytical_field([magnet], "B", points, pair_limit=96)
        self.assertGreater(sampled.call_count, 1)
        self.assertTrue(all(len(call.args[1]) <= 8 for call in sampled.call_args_list))
        np.testing.assert_allclose(actual, expected, rtol=1e-12, atol=1e-12)

    def test_applied_uniform_sphere_and_no_material_response(self):
        disable_logging()
        ng.SetNumThreads(2)
        curve = aisi1008_curve()
        sphere = magpy.magnet.Sphere(diameter=.01, polarization=(0, 0, 0))
        sphere.susceptibility = curve
        applied = .5
        expected = brentq(lambda j: float(curve.polarization(max(0., applied-j/3)/magpy.mu_0))-j, 0, 3*applied)
        solved = solve_energy(magpy.Collection(sphere, UniformField(B=(0, 0, applied))), order=4,
            maxh=.002, edge_layers=0, solver_tol=1e-9, permanent_sources=[])
        actual = magpy.getJ(solved, (0, 0, 0))
        print({"appliedPotentialSphereJT": actual.tolist(), "expectedJT": expected}, flush=True)
        np.testing.assert_allclose(actual, [0, 0, expected], atol=expected*.01, rtol=0)
        # With chi=0 the correction must vanish, including points inside the
        # permanent source. B, H and J keep their distinct SI meanings.
        empty = magpy.magnet.Sphere(diameter=.01, polarization=(0, 0, 0))
        empty.susceptibility = 0.
        magnet = magpy.magnet.Cylinder(dimension=(.0032, .0015), position=(0, 0, .012), polarization=(0, 0, 1.195))
        solved = solve_energy(magpy.Collection(empty), permanent_sources=[magnet], order=3,
            maxh=.002, edge_layers=0, solver_tol=1e-9)
        points = np.array([[0, 0, .012], [.002, 0, .012], [0, 0, .02], [0, 0, 0]])
        for getter in (magpy.getB, magpy.getH, magpy.getJ):
            actual, expected = getter(solved, points), getter(magnet, points)
            np.testing.assert_allclose(actual, expected, atol=1e-6 if getter != magpy.getH else 1, rtol=.01)

    def test_sphere_matches_exact_demagnetizing_equation(self):
        disable_logging()
        ng.SetNumThreads(2)
        curve = aisi1008_curve()
        for applied in (.05, .5, .9):
            with self.subTest(applied=applied):
                sphere = magpy.magnet.Sphere(diameter=.01, polarization=(0, 0, 0))
                sphere.susceptibility = curve
                expected = brentq(lambda j: float(curve.polarization(max(0., applied-j/3)/magpy.mu_0))-j, 0, 3*applied)
                solved = solve_energy(magpy.Collection(sphere, UniformField(B=(0, 0, applied))), order=4,
                    maxh=.002, edge_layers=0, solver_tol=1e-9)
                actual = magpy.getJ(solved, (0, 0, 0))
                print({"appliedT": applied, "expectedJT": expected, "actualJT": actual.tolist(),
                    "nonlinearResiduals": solved.nonlinear_residuals}, flush=True)
                np.testing.assert_allclose(actual, [0, 0, expected], atol=expected*.01, rtol=0)
                self.assertTrue(solved.nonlinear_converged)


if __name__ == "__main__":
    unittest.main(verbosity=2)
