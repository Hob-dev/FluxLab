"""Archive the saved original, then open a separate editable local copy."""
import json
from pathlib import Path
import adsk.core
import adsk.fusion

OUTPUT = Path.home() / "Downloads/FluxLab-Periphery-D3p2-20261119"


def run(_context: str):
    app = adsk.core.Application.get()
    design = adsk.fusion.Design.cast(app.activeProduct)
    original = app.activeDocument
    if not design or original.name != "Periphery" or original.isModified:
        raise RuntimeError("Expected the saved, unmodified original Periphery design; no export or edit performed")
    if OUTPUT.exists():
        raise RuntimeError("Working-copy directory already exists; inspect it before any repeat")
    OUTPUT.mkdir()
    archive = OUTPUT / "Periphery-original.f3d"
    step = OUTPUT / "Periphery-original.step"
    manager = design.exportManager
    if not manager.execute(manager.createFusionArchiveExportOptions(str(archive))):
        raise RuntimeError("Original archive export failed")
    if not manager.execute(manager.createSTEPExportOptions(str(step))):
        raise RuntimeError("Original STEP export failed")
    document = app.importManager.importToNewDocument(app.importManager.createFusionArchiveImportOptions(str(archive)))
    if not document or document == original:
        raise RuntimeError("Could not create a separate local working document")
    copied = adsk.fusion.Design.cast(app.activeProduct)
    print(json.dumps({"originalDocument": original.name, "originalModified": original.isModified,
        "workingDocument": document.name, "workingSaved": document.isSaved,
        "workingRoot": copied.rootComponent.name, "timelineCount": copied.timeline.count,
        "archive": str(archive), "step": str(step), "bodyCount": copied.rootComponent.bRepBodies.count}))
