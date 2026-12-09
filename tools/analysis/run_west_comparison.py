"""Single-key study of two saved projects. Keep other magnets at their Start pose.

Example: .venv/Scripts/python tools/analysis/run_west_comparison.py OUTPUT.json
Add --steel-project FILE.fluxlab for a paired preview on a working CPU FEM
installation. Steel's final seating slide has no restoring-rotation metric.
"""
import argparse
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from backend.main import SimulationRequest, simulate
from backend.nonlinear_client import cpu_worker, nonlinear_enabled
from verify_cluster_motion_load import single_key_samples


def reference(path):
    data = json.loads(path.read_bytes())
    magnets = deepcopy(data["magnets"])
    assert {m["name"] for m in magnets} == {n+d for n in ("1","2") for d in ("North","West","East","South")} and len(magnets)==8
    for m in magnets:
        assert m["gradeId"]=="N35" and m["remanence"]==1195 and m["shape"]=="cylinder" and m["dimensions"][1]==1.5
        m.update(dimensions=[2.,1.5],visible=True)
    west = next(m for m in magnets if m["name"]=="2West")
    end = data["motion"]["targets"][west["id"]]
    start_r, end_r = [Rotation.from_euler("xyz",b["rotation"],degrees=True) for b in (west,end)]
    relative = end_r*start_r.inv()
    axis = relative.as_rotvec()
    axis /= np.linalg.norm(axis)
    # The old file stores endpoint transforms, not a physical pivot. Reconstruct
    # the equivalent fixed-axis line; retain its actual *linear* position path.
    lhs = np.eye(3)-relative.as_matrix()
    rhs = np.array(end["position"])-relative.apply(west["position"])
    pivot = np.linalg.lstsq(lhs,rhs,rcond=None)[0]
    np.testing.assert_allclose(lhs@pivot,rhs,atol=1e-9)
    rows=[]
    for i in range(20):
        u=i/19
        moving={**west,**{k:(np.asarray(west[k])+u*(np.asarray(end[k])-west[k])).tolist() for k in ("position","rotation")}}
        scene=[moving if m is west else m for m in magnets]
        rotation = Rotation.from_euler("xyz",moving["rotation"],degrees=True)*start_r.inv()
        angle = float(np.degrees(rotation.as_rotvec()@axis))
        np.testing.assert_allclose(np.deg2rad(angle)*axis,rotation.as_rotvec(),atol=1e-10)
        request=SimulationRequest(magnets=scene, sensors=[], vector_plane=False,field_lines=False,
            motion_load={"target_id":west["id"],"axis":axis.tolist(),"pivot_mm":pivot.tolist()})
        load=simulate(request)["motion_load"]
        rows.append({"frame":i+1,"progress":u,"angle_deg":angle,"phase":"rotation",
            "restoring_nmm":-load["axis_torque_nmm"],**load})
    return rows


def matched_curve(steel, ref):
    if len(steel)!=20 or len(ref)!=20:
        raise ValueError("Compare only complete runs")
    x=np.array([r["angle_deg"] for r in ref])
    y=np.array([r["restoring_nmm"] for r in ref])
    assert np.all(np.diff(x)>0)
    rows=[]
    for s in steel:
        if s["phase"]=="seating":
            continue
        a=s["angle_deg"]
        if not x[0]<=a<=x[-1]:
            raise ValueError("No reference angle coverage; do not extrapolate")
        other=float(np.interp(a,x,y))
        rows.append({"steel_frame":s["frame"],"angle_deg":a,"steel_nmm":s["restoring_nmm"],
            "reference_interpolated_nmm":other,"difference_nmm":s["restoring_nmm"]-other})
    return rows


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("output",type=Path)
    p.add_argument("--reference",type=Path,default=ROOT/"public/assets/recovered-Periphery.json")
    p.add_argument("--steel-project",type=Path)
    p.add_argument("--normalized",type=Path,default=ROOT/"outputs/cpu-v2-normalized-scenes-20261121.json")
    args=p.parse_args()
    if args.output.exists():
        p.error("Use a fresh output path")
    report={"reference_sha256":hashlib.sha256(args.reference.read_bytes()).hexdigest(),
        "scope":"Computed motion loads, not physical measurements. All other magnets active and stationary.",
        "reference":"Eight Ø2 × 1.5 mm N35, saved ordinary interpolation, equivalent world pivot",
        "reference_rows":reference(args.reference),"steel_rows":[],"steel_status":"not_run"}
    try:
        if args.steel_project:
            if not nonlinear_enabled():
                raise ValueError("Nonlinear CPU FEM is required for steel")
            report["steel_sha256"]=hashlib.sha256(args.steel_project.read_bytes()).hexdigest()
            for row in single_key_samples(args.steel_project,args.normalized,"cad-magnet-w",range(1,21)):
                report["steel_rows"].append(row)
                print("Completed steel frame",row["frame"],flush=True)
            report["at_common_rotation_angles"]=matched_curve(report["steel_rows"],report["reference_rows"])
            report["steel_status"]="complete"
    except Exception as e:
        report.update(steel_status="failed",failure=str(e))
        raise
    finally:
        cpu_worker.close()
        with args.output.open("x",encoding="utf-8") as f:
            json.dump(report,f,indent=2,allow_nan=False)
