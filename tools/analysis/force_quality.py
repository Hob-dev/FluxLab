"""Explicit acceptance gates for endpoint FEM studies, never a result fitter."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import numpy as np

FORCE_REL_TOL = .02
QUADRATURE_REL_TOL = .01
GRADIENT_STEP_REL_TOL = .005
SYMMETRY_REL_TOL = .02
CONSTITUTIVE_P95_FRACTION = .01
CONSTITUTIVE_MAX_FRACTION = .05


def assess_endpoint(coarse: dict, fine: dict) -> dict:
    if coarse["progress"] != fine["progress"] or fine["method"] != "nonlinear_3d_fem":
        raise ValueError("Compare the same endpoint using the nonlinear solver")
    old = {r["name"]: r for r in coarse["forces"]}
    now = {r["name"]: r for r in fine["forces"]}
    if set(old) != set(now) or len(now) != 4:
        raise ValueError("All four cardinal magnets must be present")
    changes = []
    for name, row in now.items():
        delta = {key: abs(row[key] - old[name][key]) / max(abs(row[key]), 1e-12)
            for key in ("attractionN", "returnAlongChordN")}
        delta["forceVector"] = float(np.linalg.norm(np.array(row["forceN"]) - old[name]["forceN"]) / max(np.linalg.norm(row["forceN"]), 1e-12))
        changes.append({"name": name, "relativeChanges": delta})
    forces = np.array([row["attractionN"] for row in now.values()])
    symmetry = float(forces.max() / forces.min() - 1)
    material = fine["materialChecks"]
    volume_audits = material.get("volumeQuadratureAudits", [])
    jlast = material["sourceCurveLastJT"]
    audits = fine.get("quadratureAudits", [])
    audit_names = [audit.get("name") for audit in audits]
    complete_audits = len(audits) == 4 and len(set(audit_names)) == 4 and set(audit_names) == set(now)
    gates = {
        "forceDiscretization": all(max(row["relativeChanges"].values()) <= FORCE_REL_TOL for row in changes),
        "cardinalSymmetry": symmetry <= SYMMETRY_REL_TOL,
        "forceQuadrature": complete_audits and all(a["secondToThirdRelativeChange"] <= QUADRATURE_REL_TOL for a in audits),
        "forceMethodConsistency": complete_audits and (
            all(a.get("surfaceOffsetRelativeChange", float("inf")) <= FORCE_REL_TOL
                and a.get("airSurfaceMaxJT", float("inf")) <= 1e-8 for a in audits)
            if fine.get("forceMethod") == "stress" else
            all(a["gradientStepRelativeChange"] <= GRADIENT_STEP_REL_TOL for a in audits)),
        "nonlinearIteration": fine.get("nonlinearIterationCheck", "unavailable") == "pass",
        "curveCoverage": material["samplesPastCurveFraction"] == 0 and material.get("nearFacePastCurveFraction", 1) == 0,
        "constitutiveCentroids": material["constitutiveResidualP95T"] <= jlast * CONSTITUTIVE_P95_FRACTION
            and material["constitutiveResidualMaxT"] <= jlast * CONSTITUTIVE_MAX_FRACTION,
        "constitutiveNearFaces": material.get("nearFaceConstitutiveResidualP95T", float("inf")) <= jlast * CONSTITUTIVE_P95_FRACTION
            and material.get("nearFaceConstitutiveResidualMaxT", float("inf")) <= jlast * CONSTITUTIVE_MAX_FRACTION,
        "curveVolumeCoverage": bool(volume_audits) and all(audit.get("outside_curve_fraction", 1) == 0 for audit in volume_audits),
        "constitutiveVolumeQuadrature": bool(volume_audits) and all(
            audit.get("constitutive_residual_max_t", float("inf")) <= jlast*CONSTITUTIVE_MAX_FRACTION
            and audit.get("constitutive_residual_p95_t", float("inf")) <= jlast*CONSTITUTIVE_P95_FRACTION for audit in volume_audits),
    }
    return {"status": "pass" if all(gates.values()) else "fail", "gates": gates,
        "changes": changes, "cardinalRelativeSpread": symmetry,
        "tolerances": {"forceRelative": FORCE_REL_TOL, "quadratureRelative": QUADRATURE_REL_TOL,
            "gradientRelative": GRADIENT_STEP_REL_TOL, "symmetryRelative": SYMMETRY_REL_TOL,
            "constitutiveP95FractionOfLastJ": CONSTITUTIVE_P95_FRACTION,
            "constitutiveMaxFractionOfLastJ": CONSTITUTIVE_MAX_FRACTION},
        "scope": "Numerical nonlinear endpoint verification only; not proof of unsaturated steel, physical bench validation, or supplier-material characterization"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("coarse", type=Path)
    parser.add_argument("fine", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output and args.output.exists():
        parser.error("Choose a new output filename to retain the previous check report")
    result = assess_endpoint(json.loads(args.coarse.read_text()), json.loads(args.fine.read_text()))
    result["reports"] = {"coarse": str(args.coarse), "fine": str(args.fine)}
    encoded = json.dumps(result, indent=2, allow_nan=False)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(encoded + "\n", encoding="utf-8")
    print(encoded)
    return 0 if result["status"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
