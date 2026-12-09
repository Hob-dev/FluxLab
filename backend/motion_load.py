"""Quasistatic load on ONE magnet, in world axes. SI internally, N and N·mm at API."""
import magpylib as magpy
import numpy as np
from scipy.spatial.transform import Rotation


def active_magnets(scene):
    return [b for b in [*scene.get("magnets", []), *scene.get("cad_bodies", [])]
            if b.get("visible", True) and b.get("role", "permanent_magnet") == "permanent_magnet"]


def target_index(scene):
    matches = [i for i, b in enumerate(active_magnets(scene)) if b["id"] == scene["motion_load"]["target_id"]]
    if len(matches) != 1:
        raise ValueError("Motion load requires one uniquely identified visible permanent magnet")
    return matches[0]


def cad_cylinder(body):
    """The same validated physical cylinder as the FEM adapter, not a CAD bounding-box guess."""
    geometry = body.get("solverGeometry") or {}
    if geometry.get("kind") != "cylinder":
        raise ValueError(f"{body['name']}: magnet load analysis requires a physical cylinder snapshot")
    center = np.asarray(geometry["centerMm"], dtype=float)
    axis = np.array(geometry["axis"], dtype=float)
    axis /= np.linalg.norm(axis)
    diameter, height = geometry["diameterMm"], geometry["heightMm"]
    delta = np.asarray(body["surfaceVertices"]) - center
    axial = delta @ axis
    radial = np.linalg.norm(delta - np.outer(axial, axis), axis=1)
    if (abs(np.ptp(axial)-height) > 1e-4 or abs(axial.max()+axial.min()) > 1e-4
            or abs(radial.max()*2-diameter) > 1e-4 or np.any(radial[np.abs(axial) < height/2-1e-4] < diameter/2-1e-4)):
        raise ValueError(f"{body['name']}: physical cylinder does not match its CAD surface")
    local = Rotation.align_vectors([axis], [[0, 0, 1]])[0]
    rotation = Rotation.from_euler("xyz", body["rotation"], degrees=True)
    polarization = np.zeros(3)
    if body.get("role", "permanent_magnet") == "permanent_magnet":
        direction = np.asarray(body["magnetizationDirection"], dtype=float)
        polarization = local.inv().apply(direction/np.linalg.norm(direction))*body["remanence"]*body["polarity"]/1000
    return magpy.magnet.Cylinder(dimension=(diameter/1000, height/1000),
        position=np.asarray(body["position"])/1000 + rotation.apply(center/1000), orientation=rotation*local,
        polarization=polarization)


def load_record(request, center_m, force_n, centroid_nm, method):
    center = np.asarray(center_m)*1000
    pivot = center if request.get("pivot_mm") is None else np.asarray(request["pivot_mm"], dtype=float)
    axis = np.array(request["axis"], dtype=float)
    axis /= np.linalg.norm(axis)
    force = np.asarray(force_n)
    centroid = np.asarray(centroid_nm)*1000
    torque = centroid + np.cross(center-pivot, force)
    projected = float(torque @ axis)
    if not np.isfinite([*torque, *force, projected]).all():
        raise ValueError("Nonfinite magnetic load; no torque result accepted")
    return {"target_id": request["target_id"], "force_n": force.tolist(), "center_mm": center.tolist(),
            "pivot_mm": pivot.tolist(), "axis": axis.tolist(), "centroid_torque_nmm": centroid.tolist(),
            "pivot_torque_nmm": torque.tolist(), "axis_torque_nmm": projected, "method": method}


def permanent_load(scene, native_sources):
    index = target_index(scene)
    sources = [*native_sources, *(cad_cylinder(b) for b in active_magnets(scene) if b.get("role"))]
    target = sources[index].copy()
    target.meshing = 4000
    force, torque = np.zeros(3), np.zeros(3)
    for i, source in enumerate(sources):
        if i != index:
            f, t = magpy.getFT(source, target, pivot="centroid", eps=2e-8)
            force += np.asarray(f).reshape(3)
            torque += np.asarray(t).reshape(3)
    return load_record(scene["motion_load"], target.position, force, torque, "permanent_volume")
