"""Independent constitutive derivative and exact-sphere quadrature controls."""
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
import magpylib as magpy
import numpy as np
import ngsolve as ng
from scipy.optimize import brentq
from magpylib_material_response import UniformField, disable_logging

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.quadrature_fem import solve_quadrature, constitutive, constitutive_energy
from backend.nonlinear_materials import aisi1008_curve


class QuadratureTests(unittest.TestCase):
    def test_integration_site_storage_round_trip(self):
        from ngsolve.comp import IntegrationRuleSpace
        from backend.nonlinear_fem import AppliedMagnetModel
        ng.SetNumThreads(1)
        disable_logging()
        body = magpy.magnet.Cuboid(dimension=(.004,.004,.001),polarization=(0,0,0))
        body.susceptibility = 10.
        model = AppliedMagnetModel(body,(),maxh=.002,edge_layers=0)
        model.curve(3)
        region = model._magnets()
        space = IntegrationRuleSpace(model.mesh,order=10,definedon=region)
        rules = space.GetIntegrationRules()
        mapped = model.mesh.MapToAllElements(rules,region)
        function = ng.x+2*ng.y+3*ng.z
        expected = np.asarray(function(mapped)).ravel()
        values = ng.GridFunction(space)
        values.vec.FV().NumPy()[:] = expected
        # IR-space functions are evaluated only by their explicit quadrature
        # integrator. Arbitrary pointwise calls do not carry the local IR index.
        with ng.TaskManager():
            error = ng.Integrate((values-function)**2*ng.dx(definedon=region,intrules=rules),model.mesh)
        self.assertLess(error,1e-20)

    def test_differential_tensor_matches_finite_difference(self):
        part = SimpleNamespace(curve=aisi1008_curve(), polarization=np.zeros(3))
        for q in ([.0002,.0001,-.0003], [.02,-.01,.03], [.4,.2,-.3]):
            q = np.array(q)
            _, differential = constitutive(part, q[None,:])
            eps = np.linalg.norm(q)*1e-6
            numeric = np.column_stack([(constitutive(part, (q+eps*np.eye(3)[i])[None,:])[0][0]
                -constitutive(part, (q-eps*np.eye(3)[i])[None,:])[0][0])/(2*eps) for i in range(3)])
            np.testing.assert_allclose(differential[0], numeric, rtol=1e-5, atol=1e-6)
            self.assertGreaterEqual(float(np.linalg.eigvalsh(differential[0]).min()), -1e-8)
            energy_gradient = np.array([(constitutive_energy(part,(q+eps*np.eye(3)[i])[None,:])[0]
                -constitutive_energy(part,(q-eps*np.eye(3)[i])[None,:])[0])/(2*eps) for i in range(3)])
            np.testing.assert_allclose(energy_gradient,constitutive(part,q[None,:])[0][0],rtol=1e-6,atol=1e-9)

    def test_exact_nonlinear_sphere(self):
        ng.SetNumThreads(1)
        disable_logging()
        curve = aisi1008_curve()
        for field in (.05,.5,.9):
            with self.subTest(field=field):
                sphere = magpy.magnet.Sphere(diameter=.01, polarization=(0,0,0))
                sphere.susceptibility = curve
                expected = brentq(lambda j: float(curve.polarization(max(0.,field-j/3)/magpy.mu_0))-j,0,3*field)
                solved = solve_quadrature(magpy.Collection(sphere, UniformField(B=(0,0,field))),
                    order=4, maxh=.002, edge_layers=0, solver_tol=1e-9,check_jacobian=True)
                actual = magpy.getJ(solved, [0,0,0])
                np.testing.assert_allclose(actual, [0,0,expected], atol=expected*.01, rtol=0)
                self.assertTrue(solved.nonlinear_converged)
                self.assertLess(solved.jacobian_relative_error,1e-4)
                audit = solved.volume_diagnostics()[0]
                self.assertGreater(audit["sample_count"], 0)
                self.assertEqual(audit["quadrature_order"], 12)
                self.assertEqual(audit["outside_curve_fraction"], 0.)
                self.assertLess(audit["constitutive_residual_max_t"], 1e-12)
                self.assertLess(abs(audit["volume_mm3"]/(np.pi/6*10**3)-1), .01)
                print({"appliedT": field, "expectedJT": expected, "actualJT": actual.tolist(),
                    "seconds": solved.seconds, "residuals": solved.nonlinear_residuals}, flush=True)

    def test_warm_start_preserves_old_pose_and_matches_fresh_solve(self):
        disable_logging()
        ng.SetNumThreads(1)
        plate = magpy.magnet.Cuboid(dimension=(.004,.004,.001), polarization=(0,0,0))
        plate.susceptibility = 3.
        magnet = magpy.magnet.Cylinder(dimension=(.002,.0015), position=(0,0,.004), polarization=(0,0,1.195))
        first = solve_quadrature(plate, order=2, maxh=.001, edge_layers=0, permanent_sources=[magnet])
        points = np.array([[.001,0,.003],[0,.002,.004],[0,0,0]])
        before = magpy.getB(first, points)
        moved = magnet.copy(position=(.001,0,.004))
        second = solve_quadrature(plate, order=2, prepared_model=first._model,
            initial_solution=first, permanent_sources=[moved])
        np.testing.assert_allclose(magpy.getB(first, points), before, rtol=1e-12, atol=1e-12)
        fresh = solve_quadrature(plate, order=2, prepared_model=first._model, permanent_sources=[moved])
        np.testing.assert_allclose(magpy.getB(second, points), magpy.getB(fresh, points), rtol=1e-7, atol=1e-10)
        self.assertGreater(float(np.linalg.norm(magpy.getB(second, points)-before)), 1e-5)
        self.assertAlmostEqual(second.volume_diagnostics()[0]["volume_mm3"],16.,places=6)
        self.assertTrue(second.warm_started)

    def test_nonuniform_nonlinear_plate_jacobian(self):
        disable_logging()
        ng.SetNumThreads(1)
        plate = magpy.magnet.Cuboid(dimension=(.004,.004,.001),polarization=(0,0,0))
        plate.susceptibility = aisi1008_curve()
        magnet = magpy.magnet.Cylinder(dimension=(.002,.0015),position=(.0007,.0002,.0017),polarization=(0,0,1.195))
        solved = solve_quadrature(plate,order=2,maxh=.001,edge_layers=0,permanent_sources=[magnet],check_jacobian=True,
            progress=lambda row: print(row,flush=True))
        self.assertLess(solved.jacobian_relative_error,1e-4)
        self.assertTrue(solved.nonlinear_converged)
        condensed = solve_quadrature(plate,order=2,prepared_model=solved._model,permanent_sources=[magnet],
            check_jacobian=True,static_condensation=True)
        points = np.array([[.001,0,0],[0,0,.003],[.002,0,.002]])
        np.testing.assert_allclose(magpy.getB(condensed,points),magpy.getB(solved,points),rtol=1e-7,atol=1e-10)

    def test_nonlinear_warm_start_compensates_changed_applied_lift(self):
        disable_logging()
        ng.SetNumThreads(1)
        plate = magpy.magnet.Cuboid(dimension=(.004,.004,.001),polarization=(0,0,0))
        plate.susceptibility = aisi1008_curve()
        magnet = magpy.magnet.Cylinder(dimension=(.002,.0015),position=(.0007,.0002,.0017),polarization=(0,0,1.195))
        first = solve_quadrature(plate,order=2,maxh=.001,edge_layers=0,permanent_sources=[magnet])
        points = np.array([[.001,0,0],[0,0,.003],[.002,0,.002]])
        old_field = magpy.getB(first,points)
        moved = magnet.copy(position=(.00075,.0002,.0017))
        fixed = solve_quadrature(plate,order=2,prepared_model=first._model,initial_solution=first,permanent_sources=[moved])
        naive = solve_quadrature(plate,order=2,prepared_model=first._model,initial_solution=first,
            permanent_sources=[moved],compensate_lift=False)
        fresh = solve_quadrature(plate,order=2,prepared_model=first._model,permanent_sources=[moved])
        np.testing.assert_allclose(magpy.getB(first,points),old_field,rtol=1e-12,atol=1e-12)
        np.testing.assert_allclose(magpy.getB(fixed,points),magpy.getB(fresh,points),rtol=1e-7,atol=1e-10)
        np.testing.assert_allclose(magpy.getB(naive,points),magpy.getB(fresh,points),rtol=1e-7,atol=1e-10)
        print({"liftCompensatedResiduals":fixed.nonlinear_residuals,"naiveResiduals":naive.nonlinear_residuals},flush=True)
        self.assertLess(fixed.nonlinear_residuals[0],naive.nonlinear_residuals[0])
        self.assertTrue(fixed.lift_compensated)


if __name__ == "__main__":
    unittest.main(verbosity=2)
