from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from force_quality import assess_endpoint


def synthetic_run():
    return {"progress": 0, "method": "nonlinear_3d_fem", "nonlinearIterationCheck": "pass",
        "forces": [{"name": "Magnet " + name, "forceN": [1, 0, 0], "attractionN": 1, "returnAlongChordN": .9} for name in "NESW"],
        "quadratureAudits": [{"name": "Magnet " + name, "secondToThirdRelativeChange": .001, "gradientStepRelativeChange": .0001} for name in "NESW"],
        "materialChecks": {"sourceCurveLastJT": 2, "samplesPastCurveFraction": 0, "nearFacePastCurveFraction": 0,
            "volumeQuadratureAudits": [{"outside_curve_fraction": 0, "constitutive_residual_max_t": .005, "constitutive_residual_p95_t": .001}],
            "constitutiveResidualP95T": .001, "constitutiveResidualMaxT": .005,
            "nearFaceConstitutiveResidualP95T": .001, "nearFaceConstitutiveResidualMaxT": .005}}


class ForceQualityTests(unittest.TestCase):
    def test_cli_preserves_synthetic_evidence_and_signals_failure(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            coarse, fine, report = root / "coarse.json", root / "fine.json", root / "checks.json"
            coarse.write_text(json.dumps(synthetic_run()), encoding="utf-8")
            fine.write_text(json.dumps(synthetic_run()), encoding="utf-8")
            command = [sys.executable, str(Path(__file__).with_name("force_quality.py")), str(coarse), str(fine), "--output", str(report)]
            success = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(success.returncode, 0, success.stderr)
            self.assertEqual(json.loads(report.read_text())["status"], "pass")
            saved = report.read_bytes()
            duplicate = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(duplicate.returncode, 2)
            self.assertEqual(report.read_bytes(), saved)
            failing = synthetic_run()
            failing["materialChecks"]["nearFaceConstitutiveResidualMaxT"] = 1
            fine.write_text(json.dumps(failing), encoding="utf-8")
            failed = subprocess.run(command[:-1] + [str(root / "failed.json")], capture_output=True, text=True)
            self.assertEqual(failed.returncode, 1, failed.stderr)
            self.assertEqual(json.loads((root / "failed.json").read_text())["status"], "fail")

    def test_unchanged_synthetic_fixture_passes(self):
        a = synthetic_run()
        self.assertEqual(assess_endpoint(a, deepcopy(a))["status"], "pass")

    def test_failed_force_mesh_is_not_hidden_by_other_passes(self):
        a, b = synthetic_run(), synthetic_run()
        b["forces"][0]["attractionN"] = 1.1
        result = assess_endpoint(a, b)
        self.assertFalse(result["gates"]["forceDiscretization"])
        self.assertEqual(result["status"], "fail")

    def test_missing_near_face_or_quadrature_checks_cannot_pass(self):
        a = synthetic_run()
        del a["materialChecks"]["nearFaceConstitutiveResidualMaxT"]
        a["quadratureAudits"] = []
        result = assess_endpoint(a, a)
        self.assertFalse(result["gates"]["forceQuadrature"])
        self.assertFalse(result["gates"]["constitutiveNearFaces"])

    def test_extrapolated_curve_cannot_pass(self):
        a = synthetic_run()
        a["materialChecks"]["nearFacePastCurveFraction"] = .001
        self.assertFalse(assess_endpoint(a, a)["gates"]["curveCoverage"])

    def test_volume_extrapolation_or_missing_audit_cannot_pass(self):
        a = synthetic_run()
        a["materialChecks"]["volumeQuadratureAudits"][0]["outside_curve_fraction"] = .00001
        self.assertFalse(assess_endpoint(a, a)["gates"]["curveVolumeCoverage"])
        del a["materialChecks"]["volumeQuadratureAudits"]
        self.assertFalse(assess_endpoint(a, a)["gates"]["constitutiveVolumeQuadrature"])

    def test_repeated_audit_for_one_direction_does_not_cover_all_magnets(self):
        a = synthetic_run()
        a["quadratureAudits"] = [deepcopy(a["quadratureAudits"][0]) for _ in range(4)]
        result = assess_endpoint(a, a)
        self.assertFalse(result["gates"]["forceQuadrature"])
        self.assertFalse(result["gates"]["forceMethodConsistency"])

    def test_mismatched_endpoint_is_rejected(self):
        a, b = synthetic_run(), synthetic_run()
        b["progress"] = 1
        with self.assertRaises(ValueError):
            assess_endpoint(a, b)
