"""Export the active Fusion assembly as per-body STL files and JSON metadata.

This script runs inside Autodesk Fusion.  It is intentionally a small bridge for
machines where FluxLab's local Gmsh/OpenCASCADE DLL is blocked by Windows
Application Control.  Fusion remains the STEP reader and tessellator; FluxLab
only consumes the resulting ordinary STL/JSON files.
"""

from __future__ import annotations

import datetime as _datetime
import json
import os
import re
import traceback

import adsk.core
import adsk.fusion


def _point_mm(point: adsk.core.Point3D) -> list[float]:
    # Fusion's API length unit is centimetres.
    return [float(point.x) * 10.0, float(point.y) * 10.0, float(point.z) * 10.0]


def _vector(vector: adsk.core.Vector3D) -> list[float]:
    return [float(vector.x), float(vector.y), float(vector.z)]


def _cylindrical_faces(body: adsk.fusion.BRepBody) -> list[dict]:
    cylinders: list[dict] = []
    for index in range(body.faces.count):
        face = body.faces.item(index)
        cylinder = adsk.core.Cylinder.cast(face.geometry)
        if not cylinder:
            continue
        cylinders.append(
            {
                "origin_mm": _point_mm(cylinder.origin),
                "axis": _vector(cylinder.axis),
                "radius_mm": float(cylinder.radius) * 10.0,
                "area_mm2": float(face.area) * 100.0,
            }
        )
    return cylinders


def _safe_name(value: str, fallback: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", value.strip()).strip("._")
    return cleaned or fallback


def _body_records(root: adsk.fusion.Component):
    for index in range(root.bRepBodies.count):
        yield root.bRepBodies.item(index), ""

    for occurrence_index in range(root.allOccurrences.count):
        occurrence = root.allOccurrences.item(occurrence_index)
        component = occurrence.component
        for body_index in range(component.bRepBodies.count):
            native = component.bRepBodies.item(body_index)
            proxy = native.createForAssemblyContext(occurrence)
            if proxy:
                yield proxy, occurrence.fullPathName


def run(_context):
    ui = None
    try:
        app = adsk.core.Application.get()
        ui = app.userInterface
        design = adsk.fusion.Design.cast(app.activeProduct)
        if not design:
            ui.messageBox("Open a Fusion design before running the FluxLab exporter.")
            return

        root = design.rootComponent
        stamp = _datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        output_root = os.path.join(
            os.path.expanduser("~/Downloads"),
            "FluxLab-Fusion-Export",
            f"{_safe_name(root.name, 'assembly')}-{stamp}",
        )
        os.makedirs(output_root, exist_ok=True)

        export_manager = design.exportManager
        names: dict[str, int] = {}
        records: list[dict] = []

        for ordinal, (body, occurrence_path) in enumerate(_body_records(root), start=1):
            if not body.isSolid:
                continue

            base = _safe_name(body.name, f"body_{ordinal}")
            names[base] = names.get(base, 0) + 1
            suffix = "" if names[base] == 1 else f"_{names[base]}"
            filename = f"{base}{suffix}.stl"
            path = os.path.join(output_root, filename)

            options = export_manager.createSTLExportOptions(body, path)
            options.isBinaryFormat = True
            options.sendToPrintUtility = False
            options.meshRefinement = adsk.fusion.MeshRefinementSettings.MeshRefinementHigh
            options.unitType = adsk.fusion.DistanceUnits.MillimeterDistanceUnits
            if not export_manager.execute(options):
                raise RuntimeError(f"Fusion failed to export {body.name!r}")

            bounds = body.boundingBox
            props = body.getPhysicalProperties(
                adsk.fusion.CalculationAccuracy.HighCalculationAccuracy
            )
            records.append(
                {
                    "name": body.name,
                    "occurrence_path": occurrence_path,
                    "mesh_file": filename,
                    "is_visible": bool(body.isVisible),
                    "bounds_mm": {
                        "min": _point_mm(bounds.minPoint),
                        "max": _point_mm(bounds.maxPoint),
                    },
                    "center_of_mass_mm": _point_mm(props.centerOfMass),
                    "surface_area_mm2": float(body.area) * 100.0,
                    "volume_mm3": float(body.volume) * 1000.0,
                    "face_count": int(body.faces.count),
                    "edge_count": int(body.edges.count),
                    "cylindrical_faces": _cylindrical_faces(body),
                }
            )

        metadata = {
            "format": "fluxlab-fusion-body-export",
            "version": 1,
            "design_name": root.name,
            "source_document": app.activeDocument.name if app.activeDocument else root.name,
            "length_unit": "mm",
            "exported_at": _datetime.datetime.now(_datetime.timezone.utc).isoformat(),
            "bodies": records,
        }
        metadata_path = os.path.join(output_root, "assembly.json")
        with open(metadata_path, "w", encoding="utf-8") as stream:
            json.dump(metadata, stream, indent=2)

        ui.messageBox(
            f"Exported {len(records)} solid bodies for FluxLab.\n\n{metadata_path}",
            "FluxLab Fusion Export",
        )
    except Exception:
        if ui:
            ui.messageBox(
                "FluxLab export failed:\n\n" + traceback.format_exc(),
                "FluxLab Fusion Export",
            )


def stop(_context):
    pass
