"""Read-only Periphery checks: rerun the magnet reference; replay saved steel endpoint loads.

These are different checks. The replay verifies axis/pivot conversion, NOT a new FEM solve.
"""
import argparse
from copy import deepcopy
import gzip
import hashlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from backend.main import SimulationRequest, simulate
from backend.motion_load import cad_cylinder, load_record


def native_comparison():
    p=json.loads((ROOT/"public/assets/recovered-Periphery.json").read_text())
    old=json.loads((ROOT/"outputs/periphery-force-reference-and-image.json").read_text())["reference"]["West"]
    rows=[]
    for n in range(20):
        t=n/19
        magnets=deepcopy(p["magnets"])
        for m in magnets:
            m.update(dimensions=[2,1.5],visible=True)
            end=p["motion"]["targets"].get(m["id"],m)
            for key in ("rotation","position"):
                m[key]=(np.asarray(m[key])+t*(np.asarray(end[key])-m[key])).tolist()
        target=next(b for b in magnets if b["name"]=="2West")
        req=SimulationRequest(magnets=magnets, sensors=[], vector_plane=False, field_lines=False,
            motion_load={"target_id":target["id"],"axis":old["axis"],"pivot_mm":old["equivalentPivotMm"]})
        rows.append(simulate(req)["motion_load"]["axis_torque_nmm"])
    assert np.isfinite(rows).all()
    expected=[np.dot(old[key]["hingeTorqueNmm"],old["axis"]) for key in ("allEightStart","allEightEnd")]
    np.testing.assert_allclose([rows[0], rows[-1]],expected,rtol=.001,atol=1e-6)
    print(json.dumps({"scope":"fresh magnet-only API, all eight moving as saved, restored diameters; 2West",
                      "samples":len(rows),"axisTorqueNmm":rows,"archivedEndpointsNmm":expected}))


def steel_replay(project):
    raw=project.read_bytes()
    p=json.loads(gzip.decompress(raw))
    normalized=json.loads((ROOT/"outputs/cpu-v2-normalized-scenes-20261121.json").read_text())
    assert normalized["projectSha256"]==hashlib.sha256(raw).hexdigest()
    # Independent geometric check only: can the stress surface fit between
    # each actual magnet and steel at every prescribed frame?
    import gmsh
    from backend.cad_import import _gmsh_session
    steel=next(b for b in normalized["scenes"]["preview-1"]["cad_bodies"] if b["role"]=="soft_magnetic")
    distances=[]
    with TemporaryDirectory() as tmp, _gmsh_session():
        path=Path(tmp)/"steel.step"
        path.write_bytes(steel["solverGeometry"]["text"].encode("latin1"))
        (steel_volume,)=gmsh.model.occ.importShapes(str(path))
        assert np.allclose(steel["solverGeometry"]["originMm"],0)
        for n in range(1,21):
            bodies=normalized["scenes"][f"preview-{n}"]["cad_bodies"]
            stationary=next(b for b in bodies if b["id"]==steel["id"])
            assert np.allclose(stationary["position"],0) and np.allclose(stationary["rotation"],0)
            for b in bodies:
                if b["role"]!="permanent_magnet":
                    continue
                m=cad_cylinder(b)
                diam,height=m.dimension*1000+.1002
                span=m.orientation.apply([0,0,height])
                base=m.position*1000-span/2
                tag=gmsh.model.occ.addCylinder(*base,*span,diam/2)
                gap=gmsh.model.occ.getDistance(*steel_volume,3,tag)[0]
                assert gap>0, (n,b["id"],gap)
                distances.append(gap)
                gmsh.model.occ.remove([(3,tag)],recursive=True)
    print(json.dumps({"scope":"exact STEP clearance of expanded stress envelopes, no field solve",
                      "count":len(distances),"minimumRemainingGapMm":min(distances)}))
    for n, path in [(1,"periphery-fem-start-direct-p3-h0125-cpu-20261120.json"),(20,"periphery-fem-nonlinear-end-p4-h1p6-mst.json")]:
        scene=normalized["scenes"][f"preview-{n}"]
        rows=json.loads((ROOT/"outputs"/path).read_text())["forces"]
        residuals=[]
        for body in (b for b in scene["cad_bodies"] if b["role"]=="permanent_magnet"):
            h=p["motion"]["targets"][body["id"]]["hinge"]
            pivot=np.array(h["pivot"])+(np.array(h["seatingTranslation"]) if n==20 else 0)
            archived=next(row for row in rows if row["name"]==body["name"])
            result=load_record({"target_id":body["id"],"axis":h["axis"],"pivot_mm":pivot},
                cad_cylinder(body).position,archived["forceN"],np.array(archived["centroidTorqueNmm"])/1000,"replay")
            residuals.append(np.max(np.abs(np.array(result["pivot_torque_nmm"])-archived["hingeTorqueNmm"])))
        # Legacy STL bounds centers differ very slightly from exact cylinder snapshots.
        assert max(residuals)<1e-5, residuals
        print(json.dumps({"scope":"archived steel force/centroid torque replay, not a fresh FEM solve",
                          "frame":n,"count":len(residuals),"maxDifferenceNmm":max(residuals)}))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--steel-project",type=Path)
    opts=parser.parse_args()
    native_comparison()
    if opts.steel_project:
        steel_replay(opts.steel_project)
