import json
from copy import deepcopy
import math
from pathlib import Path
import unittest

import magpylib as magpy
import numpy as np

from periphery_force_comparison import ROOT, old_reference, force_record
from periphery_1008_sizing import update_material, endpoint_metrics


class ForceStudyTests(unittest.TestCase):
    def test_material_update_preserves_all_geometry_and_motion(self):
        project = {
            "motion": {"steps": 20, "targets": {"m": {"position": [1, 2, 3]}}},
            "cadAssemblies": [{"warnings": [], "bodies": [
                {"role": "soft_magnetic", "name": "Steel", "position": [0, 0, 0], "surfaceMesh": {"vertices": [[1, 2, 3]]}, "softMaterial": {"relativePermeability": 2000}},
                {"role": "permanent_magnet", "name": "Magnet E", "magnet": {"remanence": 1195}},
            ]}],
        }
        before = deepcopy(project)
        result = update_material(project)
        self.assertEqual(project, before)
        self.assertEqual(result["motion"], project["motion"])
        for index, body in enumerate(result["cadAssemblies"][0]["bodies"]):
            original = deepcopy(project["cadAssemblies"][0]["bodies"][index])
            if index == 0:
                original["softMaterial"] = body["softMaterial"]
                self.assertEqual(body["softMaterial"]["materialId"], "aisi-1008-linear-screening")
                self.assertAlmostEqual(body["softMaterial"]["relativePermeability"], 2082.436333783092)
            self.assertEqual(body, original)
        np.testing.assert_array_equal(endpoint_metrics({"attractionN": 1, "returnAlongChordN": 2}, {"attractionN": 3, "returnAlongChordN": 4}), [1, 2, 3, 4])

    def test_force_aggregation_and_torque_units_against_exact_dipoles(self):
        moment = .001
        distance = .01
        source = magpy.misc.Dipole(moment=(0, 0, moment))
        target = magpy.misc.Dipole(moment=(0, 0, moment), position=(0, 0, distance))
        result = force_record(source, target, pivot_mm=[1, 0, 0], travel_mm=[0, 0, 1], eps=1e-9)
        expected_force = 3 * magpy.mu_0 * moment ** 2 / (2 * math.pi * distance ** 4)
        np.testing.assert_allclose(result["forceN"], [0, 0, -expected_force], atol=1e-10, rtol=1e-6)
        self.assertAlmostEqual(result["returnAlongChordN"], expected_force, places=9)
        # One mm transverse moment arm: N times mm is already N mm.
        self.assertAlmostEqual(result["hingeTorqueNmm"][1], -expected_force, places=9)

    def test_recovered_eight_magnet_baseline_without_mutating_the_steel_study(self):
        project = json.loads((ROOT / "public/assets/recovered-Periphery.json").read_text())
        before = json.dumps(project, sort_keys=True)
        result = old_reference(project, meshing=4000)
        for direction in ("North", "East", "South", "West"):
            self.assertAlmostEqual(result[direction]["start"]["attractionN"], 1.35267725, places=6)
            self.assertAlmostEqual(result[direction]["end"]["attractionN"], .12008477, delta=.0001)
        self.assertEqual(json.dumps(project, sort_keys=True), before)


if __name__ == "__main__":
    unittest.main()
