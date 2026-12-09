"""AISI 1008 project snapshot and explicitly unqualified diameter screen.

Never fit permeability to force. Read the catalog's independently sourced
linear approximation, change only soft-material metadata in a project copy,
and compare each diameter against all four requested endpoint force metrics.
"""
from __future__ import annotations

import argparse
from copy import deepcopy
import json
from pathlib import Path
from time import perf_counter

import numpy as np

from periphery_force_comparison import ROOT, current_scene, old_reference


MATERIAL_ID = "aisi-1008-linear-screening"


def update_material(project):
    result = deepcopy(project)
    catalog = json.loads((ROOT / "data/soft-magnetic-materials.json").read_text())
    material = next(item for item in catalog["materials"] if item["id"] == MATERIAL_ID)
    changed = 0
    for assembly in result["cadAssemblies"]:
        changed_in_assembly = False
        for body in assembly["bodies"]:
            if body["role"] != "soft_magnetic" or body["name"] != "Steel":
                continue
            body["softMaterial"] = {
                "materialId": material["id"],
                **{key: material[key] for key in (
                    "relativePermeability", "saturationReferenceT", "coercivityAm",
                    "referenceTemperatureC", "sourceName", "sourceUrl",
                )},
                "notes": material["permeabilityBasis"] + ". " + material["limitations"],
            }
            changed += 1
            changed_in_assembly = True
        if changed_in_assembly:
            assembly["warnings"] = [
                warning for warning in assembly.get("warnings", [])
                if "generic AISI 1008/1018" not in warning
            ] + ["Steel is assigned AISI 1008 with a generic source-derived LINEAR SCREENING model, not supplier-characterized B-H properties. Coercivity is unknown and not solved. Force-sizing convergence and saturation validity have not passed."]
    if changed != 1:
        raise ValueError(f"Expected one Steel soft body, found {changed}")
    result.pop("savedAt", None)
    return result


def endpoint_metrics(start, end):
    return np.array([
        start["attractionN"], start["returnAlongChordN"],
        end["attractionN"], end["returnAlongChordN"],
    ])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--current", type=Path, default=Path.home() / "Downloads/Periphery-key-cluster.fluxlab")
    parser.add_argument("--project-output", type=Path, default=Path.home() / "Downloads/Periphery-key-cluster-1008.fluxlab")
    parser.add_argument("--output", type=Path, default=ROOT / "outputs/periphery-1008-sizing.json")
    parser.add_argument("--diameters", type=float, nargs="+", default=[2.0] + [i / 10 for i in range(26, 36)])
    args = parser.parse_args()
    if any(not np.isfinite(d) or d <= 0 for d in args.diameters):
        parser.error("Every diameter must be finite and greater than zero")
    if args.project_output.resolve() == args.current.resolve():
        parser.error("Use a separate project output to preserve the original")
    original = json.loads(args.current.read_text())
    project = update_material(original)
    args.project_output.write_text(json.dumps(project, separators=(",", ":")), encoding="utf-8")
    reference_project = json.loads((ROOT / "public/assets/recovered-Periphery.json").read_text())
    reference = old_reference(reference_project, 4000)["West"]
    target = endpoint_metrics(reference["start"], reference["end"])
    output = {
        "material": next(b["softMaterial"] for b in project["cadAssemblies"][0]["bodies"] if b["name"] == "Steel"),
        "projectOutput": str(args.project_output),
        "scope": "All four diameters changed jointly in memory only; N35, 1.5 mm length, centers, steel geometry and prescribed motion unchanged. Written project changes only the material snapshot, NOT magnet geometry.",
        "metricOrder": ["startAttractionN", "startChordSeparationResistanceN", "endAttractionN", "endChordReturnN"],
        "targetsN": target.tolist(),
        "reference": reference,
        "diameterScreens": [],
        "status": "UNQUALIFIED SCREEN: existing soft mesh convergence/symmetry and linear saturation gates fail. No manufacturing-ready diameter established.",
    }
    started = perf_counter()
    for diameter in args.diameters:
        frames = [current_scene(project, progress, "refined", diameter, 500) for progress in (0, 1)]
        rows = []
        for name in frames[0]["magnets"]:
            values = endpoint_metrics(frames[0]["magnets"][name]["steelOnly"], frames[1]["magnets"][name]["steelOnly"])
            errors = values / target - 1
            rows.append({"magnet": name, "metricsN": values.tolist(), "errorsPercent": (100 * errors).tolist(), "rmsRelativeError": float(np.sqrt(np.mean(errors ** 2)))})
        all_errors = np.array([row["errorsPercent"] for row in rows]) / 100
        entry = {"diameterMm": diameter, "quality": "refined", "rows": rows, "allLeverRmsRelativeError": float(np.sqrt(np.mean(all_errors ** 2))), "frames": frames}
        output["diameterScreens"].append(entry)
        print(json.dumps({key: value for key, value in entry.items() if key != "frames"}), flush=True)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(output, indent=2))
    best = min(output["diameterScreens"], key=lambda item: item["allLeverRmsRelativeError"])
    output["bestScreenDiameterMm"] = best["diameterMm"]
    # Repeat the candidate at preview quality instead of pretending refined
    # automatically means converged. Preserve both sets of unqualified values.
    output["candidatePreviewAudit"] = [current_scene(project, p, "preview", best["diameterMm"], 500) for p in (0, 1)]
    output["wallSeconds"] = perf_counter() - started
    args.output.write_text(json.dumps(output, indent=2))
    print(json.dumps({"bestScreenDiameterMm": best["diameterMm"], "wallSeconds": output["wallSeconds"], "report": str(args.output)}), flush=True)


if __name__ == "__main__":
    main()
