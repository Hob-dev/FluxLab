"""Compare complete paired reports; never replace missing/failed results."""
import argparse
import json
from pathlib import Path
import numpy as np


def compare(reference,candidate,old_default=None,verification=None):
    if reference.get("status") != "completed" or candidate.get("status") != "completed":
        raise ValueError("Both solver runs must be complete")
    for key in ("projectSha256","frame","quality","meshFingerprint","dofs","elements","threads","quadratureOrder"):
        if reference[key] != candidate[key]:
            raise ValueError(f"Paired fixture mismatch: {key}")
    actual = candidate["measurements"]
    if verification is not None:
        if verification.get("status") != "completed" or verification.get("mode") != "frozen_reference_polish":
            raise ValueError("Incomplete independent reference verification")
        for key in ("projectSha256","frame","quality","meshFingerprint","dofs","elements","threads","quadratureOrder","referenceFileSha256"):
            if verification[key] != candidate[key]:
                raise ValueError(f"Independent reference fixture mismatch: {key}")
        if verification["linearTolerance"] > 1e-10:
            raise ValueError("Reference applied-field lift is not at verification precision")
        target_residual = verification["tightReferenceVerification"]["absoluteResidualTarget"]
        if not np.isfinite(verification["nonlinearResiduals"][-1]) or verification["nonlinearResiduals"][-1] > target_residual:
            raise ValueError("Independent reference root did not converge")
    verified = (verification["measurements"] if verification else reference["tightReferenceVerification"]["measurements"])
    original = (old_default or reference)["measurements"]
    if old_default is not None:
        for key in ("projectSha256","frame","quality","meshFingerprint"):
            if old_default[key] != reference[key]:
                raise ValueError(f"Original-default fixture mismatch: {key}")
    field = np.asarray(actual["fieldT"])
    target = np.asarray(verified["fieldT"])
    if field.shape != (35,3) or target.shape != (35,3) or len(actual["forces"]) != 4 or len(verified["forces"]) != 4:
        raise ValueError("Missing cluster probes or force results")
    original_field = np.asarray(original["fieldT"])
    force = np.array([row["forceN"] for row in actual["forces"]])
    target_force = np.array([row["forceN"] for row in verified["forces"]])
    torque = np.array([row["torqueNm"] for row in actual["forces"]])
    target_torque = np.array([row["torqueNm"] for row in verified["forces"]])
    audits = actual["materialAudits"]
    targets = verified["materialAudits"]
    if len(audits) != 1 or len(targets) != 1:
        raise ValueError("Missing full-volume steel audit")
    if not np.array_equal(actual["probePositionsM"], verified["probePositionsM"]):
        raise ValueError("Observation positions differ")
    gates={"field":bool(np.allclose(field,target,rtol=1e-10,atol=1e-12)),
        "force":bool(np.allclose(force,target_force,rtol=1e-10,atol=1e-10)),
        "torque":bool(np.allclose(torque,target_torque,rtol=1e-10,atol=1e-12)),
        "material":all(np.isclose(a["maximum_j_t"],b["maximum_j_t"],rtol=1e-10,atol=1e-12)
            and np.isclose(a["mean_j_t"],b["mean_j_t"],rtol=1e-10,atol=1e-12)
            and np.isclose(a["maximum_h_am"],b["maximum_h_am"],rtol=1e-10,atol=1e-6) for a,b in zip(audits,targets,strict=True)),
        "sourceCoverage":all(np.isclose(a["outside_curve_fraction"],b["outside_curve_fraction"],rtol=1e-10,atol=1e-12)
            and np.isclose(a["outside_curve_volume_fraction"],b["outside_curve_volume_fraction"],rtol=1e-10,atol=1e-12)
            for a,b in zip(audits,targets,strict=True))}
    before = reference["timing"]["wallSeconds"]+reference["modelPreparation"]["wallSeconds"]
    after = candidate["timing"]["wallSeconds"]+candidate["modelPreparation"]["wallSeconds"]
    return {"status":"pass" if all(gates.values()) else "fail","frame":reference["frame"],"quality":reference["quality"],
        "candidateMode":candidate["mode"],"gates":gates,
        "referenceMeasuredWallSeconds":before,"candidateWallSeconds":after,"observedSpeedRatio":before/after,
        "referenceLinearTolerance":reference["linearTolerance"],"referenceNonlinearTolerance":reference["nonlinearTolerance"],
        "candidateLinearTolerance":candidate["linearTolerance"],"candidateNonlinearTolerance":candidate["nonlinearTolerance"],
        "oldDefaultWallSeconds":old_default["timing"]["wallSeconds"]+old_default["modelPreparation"]["wallSeconds"] if old_default else None,
        "referencePreparation":reference["preparation"],"candidatePreparation":candidate["preparation"],
        "referenceVerificationExtraSeconds":reference["tightReferenceVerification"]["timing"]["wallSeconds"],
        "independentVerificationSeconds":verification["timing"]["wallSeconds"] if verification else None,
        "independentVerificationInitialization":verification.get("verificationInitialization") if verification else None,
        "referencePeakWorkingSetMiB":reference["timing"]["peakSampledWorkingSetMiB"],
        "candidatePeakWorkingSetMiB":candidate["timing"]["peakSampledWorkingSetMiB"],
        "maximumFieldDifferenceVsTightReferenceT":float(np.abs(field-target).max()),
        "maximumFieldDifferenceVsOriginalDefaultT":float(np.abs(field-original_field).max()),
        "originalDefaultComparisonBasis":"Reported delta only: global/preconditioned residual tolerances do not bound individual field components. Strict gates use the separately verified tight reference.",
        "maximumForceDifferenceN":float(np.abs(force-target_force).max()),
        "maximumTorqueDifferenceNm":float(np.abs(torque-target_torque).max()),
        "maximumForceDifferenceVsOriginalDefaultN":float(np.abs(force-np.array([row["forceN"] for row in original["forces"]])).max()),
        "scope":"One paired observation, not a statistical speed guarantee or physical force qualification"}


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("reference",type=Path)
    p.add_argument("candidate",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--default-reference",type=Path)
    p.add_argument("--verification-report",type=Path)
    args=p.parse_args()
    result=compare(json.loads(args.reference.read_text()),json.loads(args.candidate.read_text()),
        json.loads(args.default_reference.read_text()) if args.default_reference else None,
        json.loads(args.verification_report.read_text()) if args.verification_report else None)
    with args.output.open("x") as file:
        json.dump(result,file,indent=2,allow_nan=False)
    print(json.dumps(result))
    raise SystemExit(0 if result["status"] == "pass" else 1)
