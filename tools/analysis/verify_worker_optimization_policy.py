"""CPU worker ownership/transfer regressions; no expensive FEM solve needed."""
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest
from unittest.mock import patch

import magpylib as magpy

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend import nonlinear_worker as worker


class WorkerPolicyTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.bodies = [{"id": "steel", "name": "Steel"}]
        self.plate = magpy.magnet.Cuboid(dimension=(.004, .004, .001), polarization=(0, 0, 0))
        self.plate.susceptibility = 3.
        self.rows = [{"id": "steel", "validity": "valid",
            "response_model": {"assumption": "test fixture"}}]
        def solve(collection, **kwargs):
            self.calls.append(kwargs)
            return SimpleNamespace(_model=kwargs.get("prepared_model") or object(),
                order=kwargs["order"], ndof=100, elements=10,
                nonlinear_converged=True, nonlinear_residuals=[1., 1e-13],
                seconds={"nonlinear_total": .1})
        self.patches = [patch.object(worker, "WORKER_ENGINE", "quadrature"),
            patch.object(worker, "OPTIMIZATION_MODE", "optimized"),
            patch.object(worker, "build_scene", side_effect=lambda scene: ([], [self.plate.copy()], deepcopy(self.bodies))),
            patch.object(worker, "solve_quadrature", side_effect=solve),
            patch.object(worker, "volume_quadrature_audit", return_value=[{"outside_curve_fraction": 0.}]),
            patch.object(worker, "material_diagnostics", side_effect=lambda *args: deepcopy(self.rows)),
            patch.object(worker, "is_cancelled", return_value=False)]
        for item in self.patches:
            item.start()
            self.addCleanup(item.stop)
        self.instance = worker.Worker()

    def request(self, revision, quality="preview", purpose="live"):
        return {"id": f"test-{revision}-{quality}", "scene": {
            "magnets": [{"revision": revision}], "soft_bodies": [], "cad_bodies": [],
            "material_quality": quality, "request_context": {"purpose": purpose}}}

    def test_warm_then_cross_quality_transfer_and_legacy_mesh_exclusion(self):
        first = self.instance.solve(self.request(1))
        source = self.instance.prepared[1]
        self.instance.solve(self.request(2))
        self.assertIs(self.calls[-1]["initial_solution"], source)
        self.assertIs(self.calls[-1]["prepared_model"], source._model)
        source = self.instance.prepared[1]
        self.instance.solve(self.request(2, "refined"))
        self.assertIs(self.calls[-1]["initial_solution"], source)
        self.assertIsNone(self.calls[-1]["prepared_model"])
        self.assertTrue(self.calls[-1]["solution_transfer"])
        self.assertTrue(self.calls[-1]["adaptive_inner"])
        self.assertTrue(self.calls[-1]["optimize_material"])
        self.assertEqual(self.calls[-1]["nonlinear_tol"], 1e-11)
        self.assertEqual(self.calls[-1]["solver_tol"], 1e-10)
        self.assertEqual(first["solver"]["optimization_mode"], "optimized")
        # A change only to unused voxel data does not discard the exact-surface mesh.
        self.bodies[0].update(physicsVertices=[[100, 0, 0]], tetrahedra=[[0, 1, 2, 3]])
        source = self.instance.prepared[1]
        self.instance.solve(self.request(3, "refined"))
        self.assertIs(self.calls[-1]["initial_solution"], source)
        # Physical pose remains part of the prepared-geometry identity.
        self.bodies[0]["position"] = [1, 0, 0]
        self.instance.solve(self.request(4, "refined"))
        self.assertIsNone(self.calls[-1]["initial_solution"])

    def test_strict_rejection_and_cancellation_preserve_accepted_owner(self):
        accepted = self.instance.solve(self.request(1))
        before = self.instance.prepared
        self.rows[0]["validity"] = "outside_linear_model"
        with self.assertRaisesRegex(ValueError, "Strict material validity"):
            self.instance.solve(self.request(2, purpose="validation"))
        self.assertIs(self.instance.prepared, before)
        self.assertEqual(list(self.instance.cache), [accepted["key"]])
        self.rows[0]["validity"] = "valid"
        with patch.object(worker, "is_cancelled", return_value=True):
            with self.assertRaisesRegex(RuntimeError, "obsolete_simulation_request"):
                self.instance.solve(self.request(3))
        self.assertIs(self.instance.prepared, before)
        self.assertEqual(list(self.instance.cache), [accepted["key"]])

    def test_eviction_releases_prepared_owner_outside_cache(self):
        self.instance.solve(self.request(1))
        self.instance.solve(self.request(2))
        # Make an older cached state the prepared source; this can occur after
        # cache hits reorder the LRU. It must not survive its cache eviction.
        oldest = next(iter(self.instance.cache.values()))[0]
        self.instance.prepared = ("old", oldest)
        self.rows[0]["validity"] = "valid"
        with patch.object(worker, "CACHE_DOFS", 150):
            hit = self.instance.solve(self.request(2))
        self.assertTrue(hit["solver"]["cache_hit"])
        self.assertEqual(len(self.instance.cache), 1)
        self.assertIsNone(self.instance.prepared)
        retained = next(iter(self.instance.cache.values()))[0]
        self.instance.solve(self.request(3))
        self.assertIs(self.calls[-1]["initial_solution"],retained)
        self.assertIn(self.instance.prepared[1], [value[0] for value in self.instance.cache.values()])

    def test_target_quality_cache_is_preferred_over_cross_quality_projection(self):
        self.instance.solve(self.request(1))
        preview = self.instance.prepared[1]
        self.instance.solve(self.request(1,"refined"))
        refined = self.instance.prepared[1]
        self.assertIsNot(preview,refined)
        response = self.instance.solve(self.request(2,"preview"))
        self.assertIs(self.calls[-1]["initial_solution"],preview)
        self.assertIs(self.calls[-1]["prepared_model"],preview._model)
        self.assertEqual(response["solver"]["warm_source"],"target_quality_cache")


if __name__ == "__main__":
    unittest.main(verbosity=2)
