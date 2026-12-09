"""Export the verified local prototype, leaving the cloud master untouched."""
import datetime
import importlib.util
import json
import os
from pathlib import Path
import adsk.core
import adsk.fusion

ROOT = Path(os.environ.get("FLUXLAB_REPO_ROOT", Path.home() / "Documents/Codex/Recovered FluxLab/FluxLab"))
OUTPUT = Path.home() / "Downloads/FluxLab-Periphery-D3p2-20261119"


def run(_context: str):
    app = adsk.core.Application.get()
    design = adsk.fusion.Design.cast(app.activeProduct)
    if not design or app.activeDocument.isSaved or not design.userParameters.itemByName("fluxlabMagnetDiameter"):
        raise RuntimeError("Expected the separate unsaved prototype document")
    spec = importlib.util.spec_from_file_location("fluxlab_export", ROOT / "tools/fusion-exporter/FluxLabFusionExporter.py")
    helper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(helper)
    mesh_dir = OUTPUT / "body-export"
    if mesh_dir.exists():
        raise RuntimeError("Prototype export exists; inspect before repeating")
    mesh_dir.mkdir()
    manager = design.exportManager
    archive = OUTPUT / "Periphery-D3p2-N35-prototype.f3d"
    step = OUTPUT / "Periphery-D3p2-N35-prototype.step"
    if not manager.execute(manager.createFusionArchiveExportOptions(str(archive))):
        raise RuntimeError("Prototype archive export failed")
    if not manager.execute(manager.createSTEPExportOptions(str(step))):
        raise RuntimeError("Prototype STEP export failed")
    records = []
    for ordinal, (body, occurrence) in enumerate(helper._body_records(design.rootComponent), 1):
        if not body.isSolid:
            raise RuntimeError("Unexpected non-solid body")
        filename = helper._safe_name(body.name, f"body_{ordinal}") + ".stl"
        options = manager.createSTLExportOptions(body, str(mesh_dir / filename))
        options.isBinaryFormat = True
        options.sendToPrintUtility = False
        options.meshRefinement = adsk.fusion.MeshRefinementSettings.MeshRefinementHigh
        options.unitType = adsk.fusion.DistanceUnits.MillimeterDistanceUnits
        if not manager.execute(options):
            raise RuntimeError("STL export failed: " + body.name)
        props = body.getPhysicalProperties(adsk.fusion.CalculationAccuracy.HighCalculationAccuracy)
        records.append({"name": body.name, "occurrence_path": occurrence, "mesh_file": filename,
            "is_visible": bool(body.isVisible),
            "bounds_mm": {"min": helper._point_mm(body.boundingBox.minPoint), "max": helper._point_mm(body.boundingBox.maxPoint)},
            "center_of_mass_mm": helper._point_mm(props.centerOfMass),
            "surface_area_mm2": body.area * 100, "volume_mm3": body.volume * 1000,
            "face_count": body.faces.count, "edge_count": body.edges.count,
            "cylindrical_faces": helper._cylindrical_faces(body)})
    metadata = {"format": "fluxlab-fusion-body-export", "version": 1,
        "design_name": "Periphery D3.2 N35 prototype", "source_document": app.activeDocument.name,
        "length_unit": "mm", "exported_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "bodies": records}
    (mesh_dir / "assembly.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(json.dumps({"archive": str(archive), "step": str(step), "metadata": str(mesh_dir / "assembly.json"),
        "bodyCount": len(records), "originalModified": [{"name": d.name, "modified": d.isModified} for d in app.documents if d.isSaved]}))
