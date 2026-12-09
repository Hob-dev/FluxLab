"""Isolated, CPU-only JSON-lines FEM worker. Never imported by the API.

Run with backend/requirements-nonlinear.txt, not FluxLab's Magpylib-5 runtime.
Native meshes/solutions stay in this process; they are never pickled or exposed
to the browser. stdin is a private parent pipe, not a network listener.
"""
from __future__ import annotations

from collections import OrderedDict, deque
from contextlib import redirect_stdout
from hashlib import sha256
import gc
import json
import os
from queue import Queue
from pathlib import Path
import sys
from threading import Lock, Thread
from time import perf_counter

import magpylib as magpy
import magpylib_material_response as response
try:
    import ngsolve as ng
except OSError as exc:
    if getattr(exc, "winerror", None) != 4551 or __name__ != "__main__":
        raise
    print("FLUXLAB_FEM_RPC "+json.dumps({"ready":False, "error":
        "Windows Application Control blocked a native Netgen/NGSolve dependency (4551). "
        "No steel solve was performed; magnet-only motion analysis is still available."}), flush=True)
    raise SystemExit(1) from exc
import numpy as np
from scipy.spatial.transform import Rotation

from backend.nonlinear_fem import solve_energy, volume_quadrature_audit
from backend.nonlinear_materials import resolve_response
from backend.nonlinear_geometry import cad_source
from backend.motion_load import target_index, load_record
from backend.force_stress import cylinder_air_surface, cuboid_air_surface, stress_force
from magpylib_material_response.fem._geometry import solid, _corners
from backend.quadrature_fem import solve_quadrature
from backend.quadrature_reference import solve_quadrature as solve_quadrature_reference

PROTOCOL = "FLUXLAB_FEM_RPC "
CACHE_ENTRIES = 2
CACHE_DOFS = 1_500_000
MAX_SAMPLE_POINTS = 250_000
_output_lock = Lock()
_cancelled = set()
_cancel_order = deque()
_cancel_lock = Lock()
WORKER_ENGINE = os.environ.get("FLUXLAB_FEM_ENGINE", "symbolic")
if WORKER_ENGINE not in ("symbolic", "quadrature"):
    raise ValueError("FLUXLAB_FEM_ENGINE must be symbolic or quadrature")
OPTIMIZATION_MODE = os.environ.get("FLUXLAB_FEM_OPTIMIZATIONS", "reference")
if OPTIMIZATION_MODE not in ("reference", "optimized"):
    raise ValueError("FLUXLAB_FEM_OPTIMIZATIONS must be reference or optimized")
WORKER_FINGERPRINT = sha256((WORKER_ENGINE+OPTIMIZATION_MODE).encode()+b"".join(Path(__file__).with_name(name).read_bytes() for name in
    ("nonlinear_worker.py", "nonlinear_fem.py", "quadrature_fem.py", "quadrature_reference.py",
     "fem_optimizations.py", "nonlinear_geometry.py", "nonlinear_materials.py", "motion_load.py", "force_stress.py"))).hexdigest()


def emit(value):
    with _output_lock:
        sys.__stdout__.write(PROTOCOL+json.dumps(value, allow_nan=False, separators=(",", ":"))+"\n")
        sys.__stdout__.flush()


def is_cancelled(request_id):
    with _cancel_lock:
        return request_id in _cancelled


def _pose(body):
    return {"position": np.asarray(body["position"])/1000,
        "orientation": Rotation.from_euler("xyz", body["rotation"], degrees=True)}


def build_scene(scene):
    permanent, soft, metadata = [], [], []
    for body in scene.get("magnets", []):
        if not body.get("visible", True):
            continue
        options = {**_pose(body), "polarization": (0, 0, body["remanence"]*body["polarity"]/1000)}
        cls = magpy.magnet.Cylinder if body["shape"] == "cylinder" else magpy.magnet.Cuboid
        permanent.append(cls(dimension=np.asarray(body["dimensions"])/1000, **options))
    soft_bodies = list(scene.get("soft_bodies", []))
    for body in scene.get("cad_bodies", []):
        if not body.get("visible", True):
            continue
        vertices, faces = body["surfaceVertices"], body["surfaceTriangles"]
        if len(vertices) < 4 or len(faces) < 4:
            raise ValueError(f"{body['name']}: CPU FEM requires the closed display surface, not the old voxel mesh")
        part = cad_source(body)
        if body["role"] == "permanent_magnet":
            permanent.append(part)
        elif body["role"] == "soft_magnetic":
            material, provenance = resolve_response(body)
            part.susceptibility = material
            soft.append(part)
            metadata.append({**body, "material_response": provenance})
    for body in soft_bodies:
        if not body.get("visible", True):
            continue
        part = magpy.magnet.Cuboid(dimension=np.asarray(body["dimensions"])/1000,
            polarization=(0, 0, 0), **_pose(body))
        material, provenance = resolve_response(body)
        part.susceptibility = material
        soft.append(part)
        metadata.append({**body, "material_response": provenance})
    return permanent, soft, metadata


def material_diagnostics(solved, bodies, audits=None):
    if solved.elements == 0:
        return [{"id": body["id"], "cell_count": 0, "mesh_divisions": [0, 0, 0],
            "mean_polarization_t": 0., "peak_polarization_t": 0., "saturation_ratio": 0.,
            "validity": "valid", "response_model": body["material_response"]} for body in bodies]
    model = solved._model
    audits = volume_quadrature_audit(solved) if audits is None else audits
    if len(audits) != len(bodies):
        raise ValueError("Material audit/body count mismatch")
    # Quadrature solutions must use their exact J(H) evaluator. Reusing the
    # symbolic model's initial susceptibility here would misreport saturation.
    exact_quadrature = hasattr(solved, "volume_diagnostics")
    if not exact_quadrature:
        j_cf = model.polarization(solved._gf, solved._lift, solved._chi)
        norm_j = ng.sqrt(ng.InnerProduct(j_cf, j_cf))
    rows = []
    for i, (body, audit) in enumerate(zip(bodies, audits, strict=True)):
        region = model.mesh.Materials(f"part{i}")
        if exact_quadrature:
            mean, volume_mm3 = audit["mean_j_t"], audit["volume_mm3"]
        else:
            volume = ng.Integrate(1, model.mesh, definedon=region, order=2*solved.order+2)
            mean = ng.Integrate(norm_j, model.mesh, definedon=region, order=2*solved.order+2)/volume
            volume_mm3 = float(volume*model.length**3*1e9)
        peak = audit["maximum_j_t"]
        curve = model.parts[i].curve
        coverage = audit["outside_curve_fraction"] if curve is not None else None
        ratio = peak/body["saturationReferenceT"]
        validity = ("outside_characterized_curve" if coverage else "valid") if curve is not None else "outside_linear_model" if ratio >= 1 else "near_limit" if ratio >= .75 else "valid"
        actual = body.get("cadVolumeMm3")
        volume_error = abs(volume_mm3/actual-1) if actual else None
        if volume_error is not None and volume_error > .01:
            raise ValueError(f"{body['name']}: FEM surface volume differs from CAD by {volume_error:.1%}; result not accepted")
        rows.append({"id": body["id"], "cell_count": sum(element.mat == f"part{i}" for element in model.mesh.Elements()),
            "mesh_divisions": [0, 0, 0], "mesh_kind": "nonlinear_fem" if curve is not None else "linear_fem",
            "mean_polarization_t": float(mean), "mean_polarization_basis": "volume_weighted_magnitude",
            "peak_polarization_t": peak, "peak_sampling": "volume quadrature; not a proven global maximum",
            "saturation_ratio": ratio, "validity": validity, "response_model": body["material_response"],
            "curve_coverage_exceeded_fraction": coverage,
            "curve_coverage_exceeded_volume_fraction": audit.get("outside_curve_volume_fraction"),
            "volume_quadrature_audit": audit, "mesh_volume_mm3": volume_mm3,
            "cad_volume_mm3": actual, "mesh_volume_error_relative": volume_error,
            "mesh_volume_check": "unavailable" if volume_error is None else "pass", "convergence_status": "not_checked"})
    return rows


def fem_motion_load(scene, solved, permanent, soft):
    index = target_index(scene)
    target = permanent[index]
    if not isinstance(target, (magpy.magnet.Cylinder, magpy.magnet.Cuboid)):
        raise ValueError("Load target needs a native cylinder, cuboid, or physical CAD cylinder snapshot")
    # A closed surface measures EVERYTHING enclosed. Check actual solids, not
    # just J at quadrature points (would miss a small enclosed body or zero J).
    offset = 5e-5
    envelope = target.copy()
    envelope.dimension = np.array(target.dimension) + 2*(offset+1e-7)
    corners = _corners(envelope)
    shell = None
    for body in [*permanent[:index], *permanent[index+1:], *soft]:
        other = _corners(body)
        if np.any(other.max(axis=0) < corners.min(axis=0)) or np.any(other.min(axis=0) > corners.max(axis=0)):
            continue
        if shell is None:
            shell = solid(envelope, target.position, .001)
        if (shell * solid(body, target.position, .001)).mass > 1e-12*shell.mass:
            raise ValueError("The 0.05 mm torque integration surface is not clear of other magnetic bodies at this pose")
    args = (target.position, target.orientation.as_matrix())
    surface = (cylinder_air_surface(*target.dimension, *args, offset=offset) if isinstance(target, magpy.magnet.Cylinder)
               else cuboid_air_surface(target.dimension, *args, offset=offset))
    if not np.all(np.linalg.norm(magpy.getJ(solved, surface.points), axis=1) <= 1e-9):
        raise ValueError("Torque integration surface failed the air check")
    f, t = stress_force(lambda p: magpy.getB(solved, p), surface, lambda p: magpy.getB(target, p))
    return load_record(scene["motion_load"], target.position, f, t, "fem_air_stress")


class Worker:
    def __init__(self):
        self.cache = OrderedDict()
        self.prepared = None

    def solve(self, message):
        scene, request_id = message["scene"], message["id"]
        quality = scene.get("material_quality", "preview")
        # ID/name metadata is intentionally included until metadata reattachment
        # has a regression: false misses are safe; false physical hits are not.
        key = sha256(json.dumps({k: scene.get(k) for k in ("magnets", "soft_bodies", "cad_bodies", "material_quality")},
            sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        started = perf_counter()
        hit = key in self.cache
        reuse_source = "exact_cache" if hit else None
        pending_prepared = None
        if hit:
            solved, rows = self.cache[key]
            self.cache.move_to_end(key)
        else:
            permanent, soft, bodies = build_scene(scene)
            all_soft = soft
            if not soft:
                raise ValueError("No visible soft matter in FEM request")
            inactive = []
            responding = [(part, body) for part, body in zip(soft, bodies, strict=True)
                if not np.isscalar(part.susceptibility) or part.susceptibility != 0]
            if responding:
                inactive = [body for part, body in zip(soft, bodies, strict=True)
                    if np.isscalar(part.susceptibility) and part.susceptibility == 0]
                soft, bodies = map(list, zip(*responding, strict=True))
            options = dict(order=3 if quality == "preview" else 4, edge_layers=3,
                maxh=min(.002 if quality == "preview" else .0016,
                    min(min(part.dimension) if isinstance(part, magpy.magnet.Cuboid) else np.ptp(part.vertices, axis=0).min() for part in soft)/2),
                solver_tol=1e-8)
            if WORKER_ENGINE == "symbolic":
                options["linear_method"] = os.environ.get("FLUXLAB_FEM_LINEAR_METHOD", "cg")
            # CPU geometry comes from closed surfaces/exact snapshots, never the
            # quality-specific legacy voxel mesh. Retain material/pose metadata.
            geometry_key = sha256(json.dumps({"soft": [{k:v for k,v in body.items()
                if k not in ("physicsVertices", "tetrahedra")} for body in bodies]}, sort_keys=True).encode()).hexdigest()
            previous = self.prepared[1] if self.prepared is not None and self.prepared[0] == geometry_key else None
            optimized = WORKER_ENGINE == "quadrature" and OPTIMIZATION_MODE == "optimized"
            reuse_source = "latest_prepared" if previous is not None else None
            if optimized and (previous is None or previous.order != options["order"]):
                # Prefer an already accepted target-quality mesh/field over
                # remeshing and cross-quality projection. A recent refinement
                # must not hide the still-cached preview needed for the next edit.
                for cached, _ in reversed(self.cache.values()):
                    if (getattr(cached,"_fluxlab_geometry_key",None) == geometry_key
                        and cached.order == options["order"]):
                        previous = cached
                        reuse_source = "target_quality_cache"
                        break
            same_order = previous is not None and previous.order == options["order"]
            prepared = previous._model if same_order else None
            if not same_order and not optimized:
                previous = None
                reuse_source = None
            if optimized:
                # Tighter terminal convergence compensates for different
                # intermediate Newton paths; material/force gates are unchanged.
                options.update(optimize_material=True, adaptive_inner=True, solution_transfer=True,
                    nonlinear_tol=1e-11,solver_tol=1e-10)

            def progress(row):
                if is_cancelled(request_id):
                    raise RuntimeError("obsolete_simulation_request")
                emit({"id": request_id, "progress": row})

            solve = (solve_quadrature if optimized else solve_quadrature_reference) if WORKER_ENGINE == "quadrature" else solve_energy
            solved = solve(magpy.Collection(*soft), permanent_sources=permanent,
                prepared_model=prepared, initial_solution=previous, progress=progress, **options)
            audits = volume_quadrature_audit(solved)
            failed = [audit for audit in audits if audit["outside_curve_fraction"] > 0]
            if failed:
                folder = Path(__file__).resolve().parents[1]/"outputs/fem-failures"
                folder.mkdir(parents=True, exist_ok=True)
                report = {"status": "outside_characterized_curve", "fingerprint": WORKER_FINGERPRINT,
                    "scene_key": key, "quality": quality, "audits": audits,
                    "nonlinear_residuals": solved.nonlinear_residuals, "seconds": solved.seconds}
                path = folder/f"{request_id}.json"
                path.write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
            rows = material_diagnostics(solved, bodies, audits)
            rows.extend({"id": body["id"], "cell_count": 0, "mesh_divisions": [0,0,0],
                "mean_polarization_t": 0., "peak_polarization_t": 0., "saturation_ratio": 0.,
                "validity": "valid", "response_model": body["material_response"]} for body in inactive)
            if hasattr(solved, "_model"):
                pending_prepared = (geometry_key, solved)
        if is_cancelled(request_id):
            raise RuntimeError("obsolete_simulation_request")
        extrapolated = [row for row in rows if row["validity"] == "outside_characterized_curve"]
        context = scene.get("request_context") or {}
        invalid = [row for row in rows if row["validity"] in ("outside_characterized_curve", "outside_linear_model")]
        if invalid and context.get("purpose") in ("validation", "benchmark"):
            # Diagnostic JSON retains the evidence. Do not retain another large
            # native FEM state outside the bounded cache/prepared-mesh owner.
            if extrapolated:
                worst = max(extrapolated, key=lambda row: row["volume_quadrature_audit"]["maximum_h_am"])["volume_quadrature_audit"]
                raise ValueError(f"Strict material coverage failed: Hmax={worst['maximum_h_am']:.6g} A/m, "
                    f"data limit={worst['curve_last_h_am']:.6g} A/m. Saturation-tail extrapolation is not qualified.")
            raise ValueError("Strict material validity failed: a linear material exceeds its saturation reference")
        # Rejected strict solves must not retain another large native state or
        # replace the previous good transfer source outside the bounded cache.
        if pending_prepared is not None:
            solved._fluxlab_geometry_key = pending_prepared[0]
            self.prepared = pending_prepared
        self.cache[key] = (solved, rows)
        while len(self.cache) > CACHE_ENTRIES or sum(item[0].ndof for item in self.cache.values()) > CACHE_DOFS:
            # A single large current result must remain sampleable. Its size is
            # exposed; it cannot accumulate alongside older large results.
            if len(self.cache) == 1:
                break
            _, evicted = self.cache.popitem(last=False)
            if self.prepared is not None and self.prepared[1] is evicted[0]:
                self.prepared = None
        gc.collect()
        warnings = ["CPU FEM: numerical validation is not physical bench validation; no hysteresis, contact dynamics or irreversible demagnetization."]
        warnings.extend(body["response_model"]["assumption"] for body in rows)
        warnings.extend(f"{body['id']}: constant-permeability extrapolation exceeds its saturation reference" for body in rows if body["validity"] == "outside_linear_model")
        warnings.extend(f"{body['id']}: outside characterized B-H data at {body['volume_quadrature_audit']['outside_curve_fraction']:.3%} of volume-quadrature sites; "
            "the package's constant-J saturation tail is used inside the self-consistent solve. This is material extrapolation, not a validated force prediction."
            for body in extrapolated)
        warnings = list(dict.fromkeys(warnings))
        load = None
        if scene.get("motion_load"):
            # On a hit, rebuild the lightweight source descriptors from THIS
            # pose, not the shared prepared model (which may now be at another pose).
            if hit:
                permanent, all_soft, _ = build_scene(scene)
            load = fem_motion_load(scene, solved, permanent, all_soft)
        return {"key": key, "bodies": rows, "motion_load": load, "solver": {"mode": "cpu_fem", "quality": quality,
            "fingerprint": WORKER_FINGERPRINT,
            "cell_count": solved.elements, "dof_count": solved.ndof, "solve_ms": (perf_counter()-started)*1000,
            "cached_solve_ms": 0., "cache_hit": hit, "warnings": warnings,
            "engine": f"NGSolve {ng.__version__}; Magpylib {magpy.__version__}; {WORKER_ENGINE} direct constitutive CPU FEM",
            "constitutive_engine": WORKER_ENGINE,
            "optimization_mode": OPTIMIZATION_MODE if WORKER_ENGINE == "quadrature" else "reference",
            "optimization_diagnostics": getattr(solved, "optimization_diagnostics", None),
            "nonlinear_converged": solved.nonlinear_converged, "seconds": solved.seconds,
            "qualification": "unqualified_material_extrapolation" if extrapolated else
                "unqualified_linear_extrapolation" if invalid else "source_covered_mesh_not_qualified",
            "warm_started": getattr(solved, "warm_started", False),
            "warm_source": reuse_source,
            "lift_compensated": getattr(solved, "lift_compensated", False),
            "full_linear_residuals": getattr(solved, "full_linear_residuals", None),
            "nonlinear_residuals": solved.nonlinear_residuals, "cache_entries": len(self.cache)}}

    def sample(self, message):
        key = message["key"]
        if key not in self.cache:
            raise ValueError("FEM solution evicted; solve this scene again")
        points = np.asarray(message["points"], dtype=float)
        if points.ndim != 2 or points.shape[1] != 3 or len(points) > MAX_SAMPLE_POINTS or not np.isfinite(points).all():
            raise ValueError("Invalid FEM observer coordinates")
        solved, _ = self.cache[key]
        field = np.asarray(magpy.getB(solved, points)).reshape(-1, 3)
        if not np.isfinite(field).all():
            raise ValueError("Nonfinite FEM field; result not accepted")
        self.cache.move_to_end(key)
        return {"field": field.tolist()}


def main():
    response.disable_logging()
    ng.ngsglobals.msg_level = 0
    ng.SetNumThreads(max(1, min(8, int(os.environ.get("FLUXLAB_FEM_THREADS", "4")))))
    pending = Queue()

    def read():
        for line in sys.stdin:
            try:
                message = json.loads(line)
                if message.get("method") == "cancel":
                    with _cancel_lock:
                        _cancelled.add(message["cancel_id"])
                        _cancel_order.append(message["cancel_id"])
                        while len(_cancel_order) > 1024:
                            _cancelled.discard(_cancel_order.popleft())
                else:
                    pending.put(message)
            except Exception as error:
                emit({"id": None, "error": str(error)})
        pending.put(None)

    Thread(target=read, daemon=True).start()
    worker = Worker()
    emit({"ready": True, "cpu_only": True, "protocol": 1, "fingerprint": WORKER_FINGERPRINT})
    while (message := pending.get()) is not None:
        try:
            with redirect_stdout(sys.stderr):
                if is_cancelled(message["id"]):
                    raise RuntimeError("obsolete_simulation_request")
                if message["method"] == "solve":
                    result = worker.solve(message)
                elif message["method"] == "sample":
                    result = worker.sample(message)
                else:
                    raise ValueError("Unknown FEM worker method")
            emit({"id": message["id"], "result": result})
        except Exception as error:
            emit({"id": message["id"], "error": f"{type(error).__name__}: {error}"})
        finally:
            with _cancel_lock:
                _cancelled.discard(message["id"])


if __name__ == "__main__":
    main()
