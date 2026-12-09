"""Synthetic policy tests, not numerical or physical benchmark results."""
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.nonlinear_worker import Worker


class MaterialPolicyTests(unittest.TestCase):
    def test_preview_reports_extrapolation_but_strict_validation_rejects_without_eviction(self):
        worker = Worker()
        solved = SimpleNamespace(ndof=10, elements=20, seconds={}, nonlinear_converged=True, nonlinear_residuals=[0.])
        rows = [{"id": "synthetic", "validity": "outside_characterized_curve",
            "response_model": {"assumption": "Synthetic fixture, not a measured material"},
            "volume_quadrature_audit": {"maximum_h_am": 300_000., "curve_last_h_am": 200_000., "outside_curve_fraction": .001}}]
        worker.cache["synthetic-key"] = (solved, rows)
        with patch("backend.nonlinear_worker.sha256") as hashed:
            hashed.return_value.hexdigest.return_value = "synthetic-key"
            preview = worker.solve({"id": "synthetic-request", "scene": {"request_context": {"purpose": "live"}}})
            self.assertEqual(preview["solver"]["qualification"], "unqualified_material_extrapolation")
            self.assertTrue(any("not a validated force" in warning for warning in preview["solver"]["warnings"]))
            for purpose in ("validation", "benchmark"):
                with self.assertRaisesRegex(ValueError, "Strict material coverage failed"):
                    worker.solve({"id": "synthetic-request", "scene": {"request_context": {"purpose": purpose}}})
                self.assertIs(worker.cache["synthetic-key"][0], solved)

    def test_strict_validation_does_not_accept_linear_saturation_extrapolation(self):
        worker = Worker()
        solved = SimpleNamespace(ndof=10, elements=20, seconds={}, nonlinear_converged=True, nonlinear_residuals=[0.])
        worker.cache["synthetic-key"] = (solved, [{"id": "synthetic", "validity": "outside_linear_model"}])
        with patch("backend.nonlinear_worker.sha256") as hashed:
            hashed.return_value.hexdigest.return_value = "synthetic-key"
            with self.assertRaisesRegex(ValueError, "linear material exceeds"):
                worker.solve({"id": "synthetic-request", "scene": {"request_context": {"purpose": "validation"}}})


if __name__ == "__main__":
    unittest.main(verbosity=2)
