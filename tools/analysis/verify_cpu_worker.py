"""Opt-in real private-pipe CPU worker integration, run with FluxLab's .venv."""
from pathlib import Path
from copy import deepcopy
import sys
from time import monotonic
import unittest
import numpy as np
import magpylib as magpy

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.nonlinear_client import cpu_worker, solve_cpu_materials
from backend.material_solver import MaterialSolveCancelled


class WorkerIntegrationTests(unittest.TestCase):
    @classmethod
    def tearDownClass(cls):
        cpu_worker.close()

    def test_nonmagnetic_plate_and_fields_use_real_worker(self):
        scene = {"material_quality": "preview", "magnets": [{"id": "m", "name": "Magnet", "visible": True,
            "shape": "cylinder", "position": [0, 0, 4], "rotation": [20, 30, 40],
            "dimensions": [3.2, 1.5], "remanence": 1195, "polarity": 1}],
            "soft_bodies": [{"id": "s", "name": "Nonmagnetic", "shape": "plate", "visible": True,
                "position": [0, 0, 0], "rotation": [0, 0, 0], "dimensions": [8, 8, 1],
                "materialId": "custom-linear", "relativePermeability": 1., "saturationReferenceT": 1.6}], "cad_bodies": []}
        solved = solve_cpu_materials(scene)
        from scipy.spatial.transform import Rotation
        magnet = magpy.magnet.Cylinder(dimension=(.0032, .0015), position=(0, 0, .004),
            orientation=Rotation.from_euler("xyz", [20, 30, 40], degrees=True), polarization=(0, 0, 1.195))
        points = np.array([[0, 0, .008], [.005, 0, .003]])
        np.testing.assert_allclose(magpy.getB(solved.sources, points, sumup=True), magpy.getB(magnet, points), rtol=1e-12, atol=1e-12)
        second = solve_cpu_materials(scene)
        self.assertTrue(second.solver["cache_hit"])
        self.assertEqual(solved.body_results[0]["peak_polarization_t"], 0)
        print({"realWorkerSolver": solved.solver, "cached": second.solver["cache_hit"]}, flush=True)

    def test_responding_plate_pose_invalidation_and_old_result_isolation(self):
        scene = {"material_quality": "preview", "magnets": [{"id": "m", "name": "Magnet", "visible": True,
            "shape": "cylinder", "position": [0, 0, 4], "rotation": [0, 0, 0],
            "dimensions": [2, 1.5], "remanence": 1195, "polarity": 1}],
            "soft_bodies": [{"id": "s", "name": "Responding", "shape": "plate", "visible": True,
                "position": [0, 0, 0], "rotation": [0, 0, 0], "dimensions": [4, 4, 1],
                "materialId": "custom-linear", "relativePermeability": 4., "saturationReferenceT": 1.6}], "cad_bodies": []}
        points = np.array([[.001, 0, .003], [0, .002, .004]])
        first = solve_cpu_materials(scene)
        before = magpy.getB(first.sources, points, sumup=True)
        self.assertGreater(first.body_results[0]["peak_polarization_t"], 0)
        # Same accepted FEM field; changing the observation pivot must not
        # remesh/re-solve or use the linear viewport. F points toward the plate.
        measured = solve_cpu_materials({**scene,"motion_load":{
            "target_id":"m","axis":[0,1,0],"pivot_mm":[-1,0,4]}})
        self.assertTrue(measured.solver["cache_hit"])
        load = measured.motion_load
        self.assertEqual(load["method"],"fem_air_stress")
        self.assertLess(load["force_n"][2],0)
        self.assertAlmostEqual(load["axis_torque_nmm"],load["centroid_torque_nmm"][1]-load["force_n"][2],places=10)
        self.assertAlmostEqual(first.body_results[0]["mesh_volume_mm3"], 16, places=6)
        moved = deepcopy(scene)
        moved["magnets"][0]["position"][0] += 1
        second = solve_cpu_materials(moved)
        self.assertFalse(second.solver["cache_hit"])
        after = magpy.getB(second.sources, points, sumup=True)
        self.assertGreater(float(np.linalg.norm(before-after)), 1e-5)
        np.testing.assert_allclose(magpy.getB(first.sources, points, sumup=True), before, rtol=1e-12, atol=1e-12)
        cancelled = deepcopy(moved)
        cancelled["magnets"][0]["position"][0] += 1
        started = monotonic()
        with self.assertRaises(MaterialSolveCancelled):
            solve_cpu_materials(cancelled, should_cancel=lambda: monotonic()-started > .02)
        # A cancelled in-flight pose must not poison prior accepted snapshots.
        np.testing.assert_allclose(magpy.getB(second.sources, points, sumup=True), after, rtol=1e-12, atol=1e-12)
        resumed = solve_cpu_materials(moved)
        self.assertTrue(resumed.solver["cache_hit"])
        print({"realRespondingPlate": first.solver, "secondPose": second.solver}, flush=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
