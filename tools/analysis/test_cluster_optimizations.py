"""Comparison must reject missing evidence and preserve strict accuracy gates."""
from copy import deepcopy
import unittest

from compare_cluster_optimizations import compare


class ComparisonTests(unittest.TestCase):
    def fixture(self):
        measurements = {"fieldT": [[.001, .002, .003]]*35,
            "probePositionsM": [[0, 0, .003]]*35,
            "forces": [{"forceN": [1, 0, 0], "torqueNm": [0, 0, 0]} for _ in range(4)],
            "materialAudits": [{"maximum_j_t": 1., "mean_j_t": .1,
                "maximum_h_am": 1000., "outside_curve_fraction": 0.,
                "outside_curve_volume_fraction": 0.}]}
        record = {"status": "completed", "projectSha256": "fixture", "frame": 20,
            "quality": "refined", "meshFingerprint": "mesh", "dofs": 100,
            "elements": 10, "threads": 4, "quadratureOrder": 12, "mode": "reference",
            "measurements": measurements, "timing": {"wallSeconds": 2., "peakSampledWorkingSetMiB": 100.},
            "modelPreparation": {"wallSeconds": .1}, "preparation": None,
            "linearTolerance": 1e-10, "nonlinearTolerance": 1e-11,
            "referenceFileSha256": "frozen reference",
            "tightReferenceVerification": {"measurements": deepcopy(measurements), "timing": {"wallSeconds": 0.}}}
        return record

    def test_complete_pair_passes_but_changed_field_fails(self):
        reference, candidate = self.fixture(), self.fixture()
        candidate["mode"] = "combined"
        self.assertEqual(compare(reference, candidate)["status"], "pass")
        candidate["measurements"]["fieldT"][0] = [.002, .002, .003]
        result = compare(reference, candidate)
        self.assertEqual(result["status"], "fail")
        self.assertFalse(result["gates"]["field"])

    def test_missing_audit_and_geometry_mismatch_are_not_passes(self):
        reference, candidate = self.fixture(), self.fixture()
        candidate["measurements"]["materialAudits"] = []
        with self.assertRaisesRegex(ValueError, "steel audit"):
            compare(reference, candidate)
        candidate = self.fixture()
        candidate["meshFingerprint"] = "other"
        with self.assertRaisesRegex(ValueError, "fixture mismatch"):
            compare(reference, candidate)
        candidate = self.fixture()
        candidate["status"] = "failed"
        with self.assertRaisesRegex(ValueError, "must be complete"):
            compare(reference, candidate)

    def test_observation_positions_must_match(self):
        reference, candidate = self.fixture(), self.fixture()
        candidate["measurements"]["probePositionsM"][0] = [0, 0, .004]
        with self.assertRaisesRegex(ValueError, "positions differ"):
            compare(reference, candidate)

    def test_explicit_reference_polish_requires_identity_and_convergence(self):
        reference, candidate = self.fixture(), self.fixture()
        verification = self.fixture()
        verification.update(mode="frozen_reference_polish",nonlinearResiduals=[1e-15],
            verificationInitialization="candidate root")
        verification["tightReferenceVerification"]["absoluteResidualTarget"] = 1e-14
        self.assertEqual(compare(reference,candidate,verification=verification)["status"],"pass")
        verification["measurements"]["fieldT"][0] = [.002,.002,.003]
        self.assertEqual(compare(reference,candidate,verification=verification)["status"],"fail")
        verification["nonlinearResiduals"] = [1e-6]
        with self.assertRaisesRegex(ValueError,"did not converge"):
            compare(reference,candidate,verification=verification)
        verification["nonlinearResiduals"] = [1e-15]
        verification["referenceFileSha256"] = "not frozen"
        with self.assertRaisesRegex(ValueError,"fixture mismatch"):
            compare(reference,candidate,verification=verification)


if __name__ == "__main__":
    unittest.main()
