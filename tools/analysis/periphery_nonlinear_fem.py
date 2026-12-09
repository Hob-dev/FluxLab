"""Isolated nonlinear 3-D STEP/FEM verification; never alters FluxLab's live solver.

Run with the separately pinned material-validation environment. AISI 1008 is
the same generic Modelica source as the existing linear preset, not a measured
supplier curve. No permeability or shape parameter is fitted to the old force.
"""
from __future__ import annotations

import argparse
import gzip
import importlib
import json
from pathlib import Path
import sys
import warnings
from time import perf_counter

import magpylib as magpy
import magpylib_material_response as response
from magpylib_material_response import solve_fem
from magpylib_material_response.fem import from_step
import numpy as np
import ngsolve
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools/fusion-exporter"))
from build_fluxlab_project import hinge_frame_pose
from backend.force_stress import cylinder_air_surface, stress_force
from backend.nonlinear_materials import aisi1008_curve


def build_magnets(project, progress):
    magnets, metadata = [], []
    for body in project["cadAssemblies"][0]["bodies"]:
        if body["role"] != "permanent_magnet" or not body["visible"]:
            continue
        center = (np.array(body["boundsMm"]["minimum"]) + body["boundsMm"]["maximum"]) / 2
        h = project["motion"]["targets"][body["id"]]["hinge"]
        R, t = hinge_frame_pose(h["pivot"], h["axis"], h["angleDeg"], progress, h.get("seatingTranslation"))
        direction = np.array(body["magnet"]["magnetizationDirection"])
        vertices = np.array(body["surfaceMesh"]["vertices"])
        delta = vertices - center
        axial = delta @ (direction / np.linalg.norm(direction))
        transverse = delta - np.outer(axial, direction / np.linalg.norm(direction))
        if abs(2 * np.linalg.norm(transverse, axis=1).max() - 3.2) > 1e-4 or abs(np.ptp(axial) - 1.5) > 1e-4:
            raise ValueError("This study requires actual D3.2 x 1.5 mm meshes, not clearance proxies")
        orientation = Rotation.from_matrix(R) * Rotation.align_vectors([direction], [[0, 0, 1]])[0]
        magnet = magpy.magnet.Cylinder(dimension=(.0032, .0015), position=(R @ center + t) / 1000,
            orientation=orientation, polarization=(0, 0, body["magnet"]["remanence"] * body["magnet"]["polarity"] / 1000))
        endR, endt = hinge_frame_pose(h["pivot"], h["axis"], h["angleDeg"], 1, h.get("seatingTranslation"))
        metadata.append({"name": body["name"], "pivotMm": R @ np.array(h["pivot"]) + t,
            "travelMm": endR @ center + endt - center})
        magnets.append(magnet)
    return magnets, metadata


def interface_refinement_points():
    """Fixed, geometry-derived observation patch, independent of computed force.

    This Periphery steel face is at radial 8.6 mm. Refine just inside it over
    the magnet footprint; retain the separate, much denser validation samples.
    These points control mesh size, not the material curve or acceptance gates.
    """
    points = []
    for axis_index, sign in [(0, 1), (0, -1), (1, 1), (1, -1)]:
        for lateral in np.linspace(-1.6, 1.6, 5):
            for z in np.linspace(-2.45, -.05, 5):
                point = [0.0, 0.0, z]
                point[axis_index] = sign * 8.55
                point[1 - axis_index] = lateral
                points.append(point)
    return np.array(points) / 1000


def run(args):
    ngsolve.SetNumThreads(args.threads)
    response.disable_logging()
    iteration = importlib.import_module("magpylib_material_response.fem._solve")
    if args.nonlinear_damping is not None or args.anderson_depth is not None or args.material_order != 1:
        if response.__version__ != "0.13.0":
            raise RuntimeError("Experimental iteration controls are guarded to material-response 0.13.0")
        if args.nonlinear_damping is not None:
            if not 0 < args.nonlinear_damping <= 1:
                raise ValueError("Numerical damping must be in (0, 1]")
            iteration.DAMPING = args.nonlinear_damping
        if args.anderson_depth is not None:
            if not 1 <= args.anderson_depth <= 20:
                raise ValueError("Anderson memory must be between 1 and 20")
            iteration.DEPTH = args.anderson_depth
        iteration.CHI_ORDER = args.material_order
    iteration_settings = {"damping": iteration.DAMPING, "andersonDepth": iteration.DEPTH,
        "materialOrder": iteration.CHI_ORDER, "tolerance": iteration.TOL, "maximumSolves": iteration.FEM_SOLVES}
    if args.solver in ("direct", "applied", "quadrature"):
        iteration_settings = {"algorithm": "direct_constitutive_damped_newton", "tolerance": 1e-8,
            "maximumSolves": 50, "linearMethod": args.linear_method, "materialProjection": False}
    project = json.loads(gzip.decompress(args.project.read_bytes()))
    curve = aisi1008_curve()
    steel = from_step(args.steel, polarization=(0, 0, 0))
    steel.susceptibility = curve if not args.linear else 2081.436333783092
    magnets, metadata = build_magnets(project, args.progress)
    if len(magnets) != 4:
        raise ValueError("This cardinal Periphery verification requires all four physical magnets to be visible")
    model = magpy.Collection(*magnets, steel)
    observers = None if args.no_magnet_observers else np.array([m.position for m in magnets])
    if args.interface_maxh_mm is not None:
        observers = interface_refinement_points() if observers is None else np.concatenate([observers, interface_refinement_points()])
    print(json.dumps({"stage": "solving", "order": args.order, "maxhMm": args.maxh_mm,
        "interfaceMaxhMm": args.interface_maxh_mm,
        "nonlinearIterationSettings": iteration_settings,
        "linear": args.linear, "progress": args.progress}), flush=True)
    started = perf_counter()
    with warnings.catch_warnings(record=True) as caught:
        # Preserve meaningful warnings without retaining every repeated SDK
        # warning during a long nonlinear assembly/iteration sequence.
        warnings.simplefilter("default")
        options = {"order": args.order, "maxh": args.maxh_mm / 1000, "edge_layers": args.edge_layers,
            "observers": observers, "observer_maxh": None if args.interface_maxh_mm is None else args.interface_maxh_mm / 1000,
            "solver_tol": 1e-7}
        if args.solver == "quadrature":
            from backend.quadrature_fem import solve_quadrature
            solved = solve_quadrature(steel, **options, permanent_sources=magnets,
                progress=lambda row: print(json.dumps(row), flush=True))
        elif args.solver in ("direct", "applied"):
            from energy_fem import solve_energy
            solved = solve_energy(model if args.solver == "direct" else steel, **options,
                permanent_sources=magnets if args.solver == "applied" else None,
                linear_method=args.linear_method,
                progress=lambda row: print(json.dumps({"stage": "newton", **row}), flush=True))
        else:
            solved = solve_fem(model, **options)
    solver_warnings = list(dict.fromkeys(str(w.message) for w in caught))
    print(json.dumps({"stage": "solved", "seconds": solved.seconds, "ndof": solved.ndof, "elements": solved.elements}), flush=True)
    # FemSolution includes all fixed magnets. Subtract them before calling
    # getFT so neither self-field nor direct permanent cross-talk masquerades
    # as steel attraction.
    def induced_field(field, observers):
        if field != "B":
            return None
        return magpy.getB(solved, observers) - magpy.getB(magnets, observers, sumup=True)
    induced = magpy.misc.CustomSource(field_func=induced_field)
    forces, quadrature_audits = [], []
    if args.force_method == "gradient":
        for magnet, record in zip(magnets, metadata, strict=True):
            F, T = magpy.getFT(induced, magnet, meshing=args.force_cells, eps=args.eps)
            F, T = np.asarray(F), np.asarray(T)
            chord = record["travelMm"] / np.linalg.norm(record["travelMm"])
            forces.append({"name": record["name"], "forceN": F.tolist(), "attractionN": float(np.linalg.norm(F)),
                "returnAlongChordN": float(-np.dot(F, chord)), "centroidTorqueNmm": (T * 1000).tolist(),
                "hingeTorqueNmm": (T * 1000 + np.cross(magnet.position * 1000 - record["pivotMm"], F)).tolist()})
        for magnet, primary in zip(magnets, forces, strict=True):
            audit = {"name": primary["name"], "levels": [{"cells": args.force_cells, "forceN": primary["forceN"]}]}
            for cells in (args.force_cells * 2, args.force_cells * 4):
                force, _ = magpy.getFT(induced, magnet, meshing=cells, eps=args.eps)
                audit["levels"].append({"cells": cells, "forceN": np.asarray(force).tolist()})
            first, middle, final = [np.array(level["forceN"]) for level in audit["levels"]]
            audit["firstToSecondRelativeChange"] = float(np.linalg.norm(middle - first) / np.linalg.norm(middle))
            audit["secondToThirdRelativeChange"] = float(np.linalg.norm(final - middle) / np.linalg.norm(final))
            alternate, _ = magpy.getFT(induced, magnet, meshing=args.force_cells * 4, eps=args.eps * 2)
            audit["gradientStepRelativeChange"] = float(np.linalg.norm(np.asarray(alternate) - final) / np.linalg.norm(final))
            quadrature_audits.append(audit)
    if args.force_method == "stress":
        # Keep the failed derivative-force route available as an explicit audit,
        # but use a first-derivative-only closed-surface stress integral for FEM.
        forces, quadrature_audits = [], []
        for magnet, record in zip(magnets, metadata, strict=True):
            levels = []
            for angular, order in [(32, 12), (64, 24), (128, 48)]:
                surface = cylinder_air_surface(.0032, .0015, magnet.position, magnet.orientation.as_matrix(),
                    offset=5e-5, angular=angular, order=order)
                F, T = stress_force(lambda pts: magpy.getB(solved, pts), surface,
                    lambda pts: magpy.getB(magnets, pts, sumup=True))
                levels.append({"angular": angular, "gaussOrder": order, "forceN": F.tolist()})
            reference, previous = np.array(levels[-1]["forceN"]), np.array(levels[-2]["forceN"])
            air_max_j = float(np.linalg.norm(magpy.getJ(solved, surface.points), axis=1).max())
            offsets = []
            for delta in [2.5e-5, 7.5e-5]:
                other_surface = cylinder_air_surface(.0032, .0015, magnet.position, magnet.orientation.as_matrix(),
                    offset=delta, angular=128, order=48)
                force, _ = stress_force(lambda pts: magpy.getB(solved, pts), other_surface,
                    lambda pts: magpy.getB(magnets, pts, sumup=True))
                air_max_j = max(air_max_j, float(np.linalg.norm(magpy.getJ(solved, other_surface.points), axis=1).max()))
                offsets.append({"offsetM": delta, "forceN": force.tolist(),
                    "relativeDifference": float(np.linalg.norm(force - reference) / np.linalg.norm(reference))})
            quadrature_audits.append({"name": record["name"], "levels": levels,
                "secondToThirdRelativeChange": float(np.linalg.norm(reference - previous) / np.linalg.norm(reference)),
                "airSurfaceMaxJT": air_max_j, "surfaceOffsets": offsets,
                "surfaceOffsetRelativeChange": max(level["relativeDifference"] for level in offsets)})
            chord = record["travelMm"] / np.linalg.norm(record["travelMm"])
            forces.append({"name": record["name"], "forceN": F.tolist(), "attractionN": float(np.linalg.norm(F)),
                "returnAlongChordN": float(-np.dot(F, chord)), "centroidTorqueNmm": (T * 1000).tolist(),
                "hingeTorqueNmm": (T * 1000 + np.cross(magnet.position * 1000 - record["pivotMm"], F)).tolist()})
    meshes = json.loads((ROOT / "outputs/periphery-conforming-meshes.json").read_text())["meshes"]
    mesh = meshes[-1]["mesh"]
    tetra = np.array(mesh["vertices"])[mesh["tetrahedra"]]
    volumes = np.abs(np.linalg.det(np.stack([tetra[:, 1] - tetra[:, 0], tetra[:, 2] - tetra[:, 0], tetra[:, 3] - tetra[:, 0]], axis=-1))) / 6
    pts = tetra.mean(axis=1) / 1000
    # Explicit near-face probes under every magnet, in addition to cell centres.
    # Never claim a coarse centroid sample is the maximum over the solid.
    near_face = []
    for axis_index, sign in [(0, 1), (0, -1), (1, 1), (1, -1)]:
        for depth in [.01, .05, .15, .4]:
            for lateral in np.linspace(-2.0, 2.0, 25):
                for z in np.linspace(-3.0, -.01, 25):
                    point = [0, 0, z]
                    point[axis_index] = sign * (8.6 - depth)
                    point[1 - axis_index] = lateral
                    near_face.append(point)
    near_face = np.array(near_face) / 1000
    H = magpy.getH(solved, pts)
    J = magpy.getJ(solved, pts)
    hnorm, jnorm = np.linalg.norm(H, axis=1), np.linalg.norm(J, axis=1)
    expectedJ = curve.polarization(hnorm)
    constitutive_error = np.abs(jnorm - expectedJ)
    face_H = np.linalg.norm(magpy.getH(solved, near_face), axis=1)
    face_J = np.linalg.norm(magpy.getJ(solved, near_face), axis=1)
    # Air returns J=0. These points all lie inward of the outer planar steel
    # face, never in the physical magnets; rounded-away boundary points are air.
    face_inside = face_J > 1e-10
    face_residual = np.abs(face_J[face_inside] - curve.polarization(face_H[face_inside]))
    volume_audits = []
    if args.solver in ("direct", "applied", "quadrature"):
        from backend.nonlinear_fem import volume_quadrature_audit
        volume_audits = volume_quadrature_audit(solved)
    worst_faces = np.argsort(face_residual)[-10:][::-1]
    result = {"method": "nonlinear_3d_fem" if not args.linear else "linear_3d_fem", "magpylib": magpy.__version__,
        "solverAlgorithm": args.solver, "directNonlinearResiduals": getattr(solved, "nonlinear_residuals", None),
        "materialResponse": response.__version__, "order": args.order, "maxhMm": args.maxh_mm, "progress": args.progress,
        "interfaceMaxhMm": args.interface_maxh_mm, "threads": args.threads,
        "nonlinearIterationSettings": iteration_settings,
        "dofs": solved.ndof, "elements": solved.elements, "seconds": solved.seconds, "wallSeconds": perf_counter() - started,
        "forces": forces, "forceCells": args.force_cells if args.force_method == "gradient" else None,
        "gradientStepM": args.eps if args.force_method == "gradient" else None, "quadratureAudits": quadrature_audits,
        "forceMethod": args.force_method, "solverWarnings": solver_warnings,
        "nonlinearIterationCheck": "fail" if any("did not settle" in w for w in solver_warnings) else "pass",
        "materialChecks": {"sampleCount": len(pts), "peakPolarizationT": float(jnorm.max()), "meanPolarizationT": float(np.average(jnorm, weights=volumes)),
            "volumeQuadratureAudits": volume_audits,
            "meanBasis": "volume-weighted magnitude at conforming cell centres",
            "sourceCurveLastHAm": float(curve.H_last), "sourceCurveLastJT": float(curve.J_last),
            "samplesPastCurveFraction": float(np.mean(hnorm > curve.H_last)),
            "constitutiveResidualMaxT": float(constitutive_error.max()), "constitutiveResidualP95T": float(np.quantile(constitutive_error, .95)),
            "oldLinearGuardT": 1.6, "samplesOverOldLinearGuardFraction": float(np.mean(jnorm > 1.6)),
            "nearFaceSamples": int(face_inside.sum()), "nearFacePeakJT": float(face_J.max()),
            "nearFaceOverOldLinearGuardFraction": float(np.mean(face_J[face_inside] > 1.6)),
            "nearFacePastCurveFraction": float(np.mean(face_H[face_inside] > curve.H_last)),
            "nearFaceConstitutiveResidualMaxT": float(face_residual.max()), "nearFaceConstitutiveResidualP95T": float(np.quantile(face_residual, .95)),
            "nearFaceWorstResiduals": [{"pointMm": (near_face[face_inside][i] * 1000).tolist(),
                "fieldHAm": float(face_H[face_inside][i]), "polarizationJT": float(face_J[face_inside][i]),
                "residualT": float(face_residual[i])} for i in worst_faces]},
        "sources": ["https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/Steel/AISI_1008.mo",
            "https://github.com/modelica/ModelicaStandardLibrary/blob/v4.1.0/Modelica/Magnetic/FluxTubes/Material/SoftMagnetic/mu_rApprox.mo"],
        "limitations": ["Generic source curve, not supplier characterization", "No hysteresis or mechanical contact",
            "Not qualified until mesh/order, force quadrature and constitutive/coverage checks pass", "Live FluxLab remains unchanged"]}
    args.output.write_text(json.dumps(result, indent=2, allow_nan=False), encoding="utf-8")
    print(json.dumps({"stage": "complete", "report": str(args.output), "forces": forces,
        "materialChecks": result["materialChecks"]}, allow_nan=False), flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("project", type=Path)
    p.add_argument("steel", type=Path)
    p.add_argument("--order", type=int, default=3)
    p.add_argument("--maxh-mm", type=float, default=2)
    p.add_argument("--interface-maxh-mm", type=float, default=None,
        help="Optional local mesh size on a fixed patch just inside the four steel faces")
    p.add_argument("--edge-layers", type=int, default=3)
    p.add_argument("--force-cells", type=int, default=500)
    p.add_argument("--eps", type=float, default=2e-8)
    p.add_argument("--progress", type=float, default=0)
    p.add_argument("--force-method", choices=["stress", "gradient"], default="stress")
    p.add_argument("--threads", type=int, default=4)
    p.add_argument("--nonlinear-damping", type=float, default=None,
        help="Isolated 0.13.0 numerical iteration experiment; does not alter the material curve or tolerance")
    p.add_argument("--anderson-depth", type=int, default=None)
    p.add_argument("--material-order", type=int, choices=[1, 2, 3], default=1,
        help="Order of the spatial log-susceptibility approximation; isolated 0.13.0 verification only")
    p.add_argument("--linear", action="store_true")
    p.add_argument("--solver", choices=["projected", "direct", "applied", "quadrature"], default="projected")
    p.add_argument("--linear-method", choices=["cg", "sparsecholesky"], default="cg")
    p.add_argument("--no-magnet-observers", action="store_true",
        help="Applied-magnet formulation only: reproduce the worker's soft-only mesh without magnet-centre air refinement")
    p.add_argument("--output", type=Path, required=True)
    args = p.parse_args()
    if args.output.exists() or args.output.with_suffix(".failure.json").exists():
        p.error("Output already exists; choose a new filename to retain prior evidence")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    try:
        run(args)
    except Exception as error:
        # A failed solve is evidence, not a missing or deceptively successful
        # result. Preserve it separately; never overwrite a completed report.
        failure = {"status": "failed", "exception": type(error).__name__, "message": str(error),
            "project": str(args.project), "steel": str(args.steel), "progress": args.progress,
            "order": args.order, "maxhMm": args.maxh_mm, "interfaceMaxhMm": args.interface_maxh_mm,
            "requestedNonlinearDamping": args.nonlinear_damping, "requestedAndersonDepth": args.anderson_depth,
            "materialOrder": args.material_order}
        args.output.with_suffix(".failure.json").write_text(json.dumps(failure, indent=2), encoding="utf-8")
        raise
