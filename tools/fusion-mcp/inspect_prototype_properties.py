"""Read high-accuracy native properties for independent STEP round-trip checks."""
import json
from pathlib import Path
import adsk.core
import adsk.fusion


def run(_context: str):
    app = adsk.core.Application.get()
    design = adsk.fusion.Design.cast(app.activeProduct)
    if not design or not design.userParameters.itemByName("fluxlabMagnetDiameter"):
        raise RuntimeError("Expected prototype document")
    rows = []
    for body in design.rootComponent.bRepBodies:
        props = body.getPhysicalProperties(adsk.fusion.CalculationAccuracy.VeryHighCalculationAccuracy)
        rows.append({"name": body.name, "volume_mm3": props.volume * 1000,
            "body_volume_mm3": body.volume * 1000,
            "center_of_mass_mm": [v * 10 for v in props.centerOfMass.asArray()]})
    output = Path.home() / "Downloads/FluxLab-Periphery-D3p2-20261119/body-export/very-high-accuracy-properties.json"
    # Analysis artifact only; no CAD or source-export geometry is changed.
    output.write_text(json.dumps({"bodies": rows, "accuracy": "VeryHighCalculationAccuracy", "publishedRelativeVolumeError": .0001}, indent=2), encoding="utf-8")
    print(json.dumps({"properties": rows, "file": str(output)}))
