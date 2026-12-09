"""Isolated paired CPU cluster benchmark; never edits or posts a project.

Run configurations sequentially, each in a fresh process. Preserve original
default-reference and tighter verification results separately, including costs.
"""
from pathlib import Path
import os
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import argparse
import ctypes
import gzip
from hashlib import sha256
import json
import platform
import sys
from threading import Event, Thread
from time import perf_counter, process_time

import numpy as np
import magpylib as magpy
import ngsolve as ng
from magpylib_material_response import disable_logging

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from backend.nonlinear_worker import build_scene
from backend.quadrature_fem import solve_quadrature
from backend.quadrature_reference import solve_quadrature as reference_solve
from backend.force_stress import cylinder_air_surface, stress_force
from backend.nonlinear_fem import AppliedMagnetModel


class MemoryCounters(ctypes.Structure):
    _fields_ = [("cb",ctypes.c_ulong),("faults",ctypes.c_ulong)]+[(name,ctypes.c_size_t) for name in
        ("peak", "working", "pagePeak", "page", "nonpagePeak", "nonpage", "usage", "usagePeak")]


def working_set():
    counters = MemoryCounters()
    counters.cb = ctypes.sizeof(counters)
    if not ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.c_void_p(-1),ctypes.byref(counters),counters.cb):
        raise ctypes.WinError()
    return counters.working/2**20


def timed(action):
    stop = Event()
    samples = [working_set()]
    def monitor():
        while not stop.wait(.1):
            samples.append(working_set())
    monitor_thread = Thread(target=monitor,daemon=True)
    monitor_thread.start()
    wall,cpu = perf_counter(),process_time()
    try:
        result = action()
    finally:
        elapsed,cpu = perf_counter()-wall,process_time()-cpu
        stop.set()
        monitor_thread.join()
        samples.append(working_set())
    return result,{"wallSeconds":elapsed,"cpuSeconds":cpu,
        "workingSetStartMiB":samples[0],"workingSetEndMiB":samples[-1],"peakSampledWorkingSetMiB":max(samples)}


def mesh_fingerprint(solution):
    mesh = solution._model.mesh
    points = np.array([point.p for point in mesh.ngmesh.Points()],dtype=np.float64)
    digest = sha256(points.tobytes())
    for element in mesh.Elements():
        vertices = [vertex.nr for vertex in element.vertices]
        digest.update(str(element.type).encode()+b"\0"+str(element.mat).encode()+b"\0")
        digest.update(np.array([len(vertices),*vertices],dtype=np.int64).tobytes())
    return digest.hexdigest()


PROBES = np.array([[x,y,z] for z in (-6.,-3.,1.,5.,10.)
    for x,y in ((0.,0.),(-10.,0.),(10.,0.),(0.,-10.),(0.,10.),(3.,3.),(-3.,-3.))])/1000


def measurements(solution,permanent):
    field = magpy.getB(solution,PROBES)
    force_rows = []
    for index,magnet in enumerate(permanent):
        diameter,height = magnet.dimension
        surface = cylinder_air_surface(diameter,height,magnet.position,magnet.orientation.as_matrix(),
            offset=5e-5,angular=64,order=24)
        air_j = float(np.linalg.norm(magpy.getJ(solution,surface.points),axis=1).max())
        if air_j > 1e-9:
            raise ValueError("Force surface is not entirely in air; no valid force comparison")
        force,torque = stress_force(lambda points:magpy.getB(solution,points),surface,
            lambda points:magpy.getB(magnet,points))
        force_rows.append({"magnetIndex":index,"forceN":force.tolist(),"torqueNm":torque.tolist(),"surfaceMaxJT":air_j})
    return {"probePositionsM":PROBES.tolist(),"fieldT":np.asarray(field).tolist(),
        "forces":force_rows,"materialAudits":solution.volume_diagnostics()}


def run(args):
    ng.SetNumThreads(args.threads)
    disable_logging()
    raw = args.project.read_bytes()
    project = json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)
    frames = json.loads(args.transforms.read_text())
    assert frames["projectSha256"] == sha256(raw).hexdigest()
    scenes = json.loads(args.scenes.read_text())
    assert scenes["projectSha256"] == frames["projectSha256"]
    def scene_at(frame,quality):
        return scenes["scenes"][f"{quality}-{frame}"]
    def options(quality):
        return {"order":3 if quality == "preview" else 4,"maxh":.002 if quality == "preview" else .0016,
            "edge_layers":3,"solver_tol":1e-8}
    initial = None
    initial_fields = None
    preparation = None
    if args.initial_frame is not None:
        p,s,_ = build_scene(scene_at(args.initial_frame,args.initial_quality))
        seed_options = options(args.initial_quality)
        seed_solve = reference_solve
        if args.seed_mode == "optimized":
            seed_solve = solve_quadrature
            seed_options.update(optimize_material=True,adaptive_inner=True,solver_tol=1e-10,nonlinear_tol=1e-11)
        seed_options["progress"] = lambda row: print(json.dumps({"mode":"seed-"+args.seed_mode,**row}),flush=True) if row["stage"] == "newton" else None
        initial,preparation = timed(lambda:seed_solve(magpy.Collection(*s),permanent_sources=p,**seed_options))
        preparation["mode"] = args.seed_mode
        initial_fields = np.asarray(magpy.getB(initial,PROBES)).copy()
        with args.output.with_suffix(".seed.json").open("x",encoding="utf-8") as file:
            json.dump({"status":"seed_complete_not_target_result","projectSha256":frames["projectSha256"],
                "frame":args.initial_frame,"quality":args.initial_quality,"timing":preparation,
                "nonlinearResiduals":initial.nonlinear_residuals,"fieldT":initial_fields.tolist(),
                "probePositionsM":PROBES.tolist(),"scope":"Preview seed only; not refined accuracy or timing"},
                file,indent=2,allow_nan=False)
    permanent,soft,_ = build_scene(scene_at(args.frame,args.quality))
    assert len(permanent) == 4 and len(soft) == 1, "This benchmark requires all four magnets and the steel housing"
    collection = magpy.Collection(*soft)
    same_order = initial is not None and initial.order == options(args.quality)["order"]
    kwargs = {**options(args.quality),"permanent_sources":permanent}
    if same_order:
        kwargs.update(prepared_model=initial._model,initial_solution=initial)
        model = initial._model
        model_timing = {"wallSeconds":0.,"cpuSeconds":0.}
    else:
        model,model_timing = timed(lambda:AppliedMagnetModel(collection,permanent,
            maxh=options(args.quality)["maxh"],edge_layers=3))
        kwargs["prepared_model"] = model
    model.curve(options(args.quality)["order"])
    fingerprint = mesh_fingerprint(type("MeshOwner",(),{"_model":model})())
    if args.dry_run:
        print(json.dumps({"status":"harness_mesh_check_only","fingerprint":fingerprint,
            "elements":model.mesh.ne,"modelPreparation":model_timing}),flush=True)
        return
    def progress(row):
        if row["stage"] in ("newton","transfer"):
            print(json.dumps({"mode":args.mode,"frame":args.frame,**row}),flush=True)
        if args.require_transfer and row["stage"] == "transfer" and not row["selected"]:
            raise ValueError("Transfer rejected; required-transfer experiment stopped without claiming a target result")
    kwargs["progress"] = progress
    if args.mode == "reference":
        solve = reference_solve
        if args.accuracy == "verification":
            kwargs.update(solver_tol=1e-10,nonlinear_tol=1e-11)
    else:
        solve = solve_quadrature
        kwargs.update(optimize_material=args.mode in ("material","combined","transfer"),
            adaptive_inner=args.mode in ("adaptive","combined","transfer"),nonlinear_tol=1e-11,solver_tol=1e-10)
        if args.mode == "transfer" and initial is not None and not same_order:
            kwargs.update(initial_solution=initial,solution_transfer=True,transfer_method=args.transfer_method)
    solution, timing = timed(lambda:solve(collection,**kwargs))
    if initial is not None:
        np.testing.assert_allclose(magpy.getB(initial,PROBES),initial_fields,rtol=0,atol=1e-14,
            err_msg="Target solve mutated the accepted seed solution")
    original = measurements(solution,permanent)
    with args.output.with_suffix(".default.json").open("x",encoding="utf-8") as file:
        json.dump({"status":"default_run_complete_verification_pending","mode":args.mode,
            "frame":args.frame,"quality":args.quality,"timing":timing,
            "solverSeconds":solution.seconds,"measurements":original},file,indent=2,allow_nan=False)
    # A verified root, computed with the UNMODIFIED reference equations and
    # tighter accuracy. Its extra cost is NOT hidden in the default run time.
    verified = None
    if args.mode == "reference" or args.reference_polish:
        absolute_target = max(1e-14,solution.nonlinear_residuals[0]*1e-11)
        if args.mode == "reference" and kwargs["solver_tol"] <= 1e-10 and solution.nonlinear_residuals[-1] <= absolute_target:
            polished,polish_timing = solution,{"wallSeconds":0.,"cpuSeconds":0.}
        else:
            # The old stopping rule normalizes to EACH solve's initial norm.
            # Convert the desired stricter cold-run absolute target to that
            # warm normalization, rather than demanding unattainable roundoff.
            relative_target = min(1e-8,absolute_target/solution.nonlinear_residuals[-1])
            polished,polish_timing = timed(lambda:reference_solve(collection,
                prepared_model=solution._model,initial_solution=solution,permanent_sources=permanent,
                order=solution.order,solver_tol=1e-10,nonlinear_tol=relative_target))
        assert polished.nonlinear_residuals[-1] <= absolute_target, "Tight reference absolute convergence failed"
        verified = {"timing":polish_timing,"measurements":measurements(polished,permanent),
            "absoluteResidualTarget":absolute_target,"nonlinearResiduals":polished.nonlinear_residuals,
            "linearTolerance":1e-10,"initialization":"candidate root" if args.mode != "reference" else "original reference root",
            "scope":"Independent frozen-reference equation solve, not a second cold solve"}
    record = {"status":"completed","projectSha256":frames["projectSha256"],
        "mode":args.mode,"frame":args.frame,"quality":args.quality,
        "initialFrame":args.initial_frame,"initialQuality":args.initial_quality if initial else None,
        "initialStateIsolationPassed":initial is not None,
        "platform":platform.platform(),"python":sys.version,"ngsolve":ng.__version__,"magpylib":magpy.__version__,
        "threads":args.threads,"referenceFileSha256":sha256((ROOT/"backend/quadrature_reference.py").read_bytes()).hexdigest(),
        "sourceFiles":{name:sha256((ROOT/"backend"/name).read_bytes()).hexdigest() for name in
            ("quadrature_reference.py","quadrature_fem.py","fem_optimizations.py","nonlinear_fem.py","nonlinear_materials.py","nonlinear_geometry.py")},
        "nonlinearTolerance":kwargs.get("nonlinear_tol",1e-8),"linearTolerance":kwargs["solver_tol"],
        "quadratureOrder":2*solution.order+4,
        "meshFingerprint":fingerprint,"dofs":solution.ndof,"elements":solution.elements,
        "modelPreparation":model_timing,"preparation":preparation,"timing":timing,"solverSeconds":solution.seconds,
        "nonlinearResiduals":solution.nonlinear_residuals,"optimizationDiagnostics":getattr(solution,"optimization_diagnostics",None),
        "measurements":original,"tightReferenceVerification":verified,
        "scope":"Paired numerical performance/accuracy study, not force mesh convergence or physical bench qualification"}
    with args.output.open("x",encoding="utf-8") as file:
        json.dump(record,file,indent=2,allow_nan=False)
    if args.reference_polish:
        verification_record = {**record,"mode":"frozen_reference_polish",
            "measurements":verified["measurements"],"timing":verified["timing"],
            "linearTolerance":1e-10,"nonlinearTolerance":relative_target,
            "nonlinearResiduals":polished.nonlinear_residuals,"optimizationDiagnostics":None,
            "verificationInitialization":verified["initialization"],"scope":verified["scope"]}
        with args.output.with_suffix(".verification.json").open("x",encoding="utf-8") as file:
            json.dump(verification_record,file,indent=2,allow_nan=False)
    print(json.dumps({"report":str(args.output),"timing":timing,"solverSeconds":solution.seconds}),flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project",type=Path)
    parser.add_argument("transforms",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--mode",choices=("reference","material","adaptive","combined","transfer"),required=True)
    parser.add_argument("--frame",type=int,default=20)
    parser.add_argument("--quality",choices=("preview","refined"),default="preview")
    parser.add_argument("--initial-frame",type=int)
    parser.add_argument("--initial-quality",choices=("preview","refined"),default="preview")
    parser.add_argument("--seed-mode",choices=("reference","optimized"),default="reference")
    parser.add_argument("--reference-polish",action="store_true",
        help="Also independently solve the frozen reference equations from the candidate root; record its separate cost")
    parser.add_argument("--require-transfer",action="store_true",
        help="Abort a rejected-transfer experiment before its redundant cold fallback; this is not a pass")
    parser.add_argument("--transfer-method",choices=("h1","interpolate"),default="interpolate")
    parser.add_argument("--threads",type=int,default=4)
    parser.add_argument("--scenes",type=Path,default=ROOT/"outputs/cpu-v2-normalized-scenes-20261121.json")
    parser.add_argument("--dry-run",action="store_true")
    parser.add_argument("--accuracy",choices=("default","verification"),default="default",
        help="Reference only: also measure the unchanged reference at candidate precision")
    args = parser.parse_args()
    if args.reference_polish and args.mode == "reference":
        parser.error("Reference runs already verify themselves; --reference-polish is for candidate runs")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    if args.output.exists() or any(args.output.with_suffix(suffix).exists() for suffix in
            (".failure.json",".default.json",".seed.json",".verification.json",".cancelled.json")):
        parser.error("Refusing to overwrite evidence")
    try:
        run(args)
    except Exception as error:
        args.output.with_suffix(".failure.json").write_text(json.dumps({"status":"failed",
            "exception":type(error).__name__,"message":str(error),"configuration":vars(args)},default=str,indent=2))
        raise
