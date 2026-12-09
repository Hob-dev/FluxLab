"""Parametric pocket revision in the unsaved local working copy only."""
import json
import math
import adsk.core
import adsk.fusion


def run(_context: str):
    app = adsk.core.Application.get()
    d = adsk.fusion.Design.cast(app.activeProduct)
    if not d or app.activeDocument.isSaved:
        raise RuntimeError("Activate the separate, unsaved local working copy; never edit the saved original")
    root = d.rootComponent
    if root.bRepBodies.count != 10:
        raise RuntimeError("Expected the ten-body Periphery assembly")
    dimension = d.allParameters.itemByName("d290")
    if not dimension or abs(dimension.value * 10 - 2.2) > 1e-7:
        raise RuntimeError("Pocket diameter is not the inspected original 2.2 mm; inspect before editing")
    levers = [root.bRepBodies.itemByName("Lever " + s) for s in "NESW"]
    before = {b.name: b.volume * 1000 for b in root.bRepBodies}
    unhealthy_before = [{"name": d.timeline.item(i).name, "state": int(d.timeline.item(i).entity.healthState)}
        for i in range(d.timeline.count)
        if d.timeline.item(i).entity and hasattr(d.timeline.item(i).entity, "healthState")
        and d.timeline.item(i).entity.healthState != adsk.fusion.FeatureHealthStates.HealthyFeatureHealthState]
    for name, value, comment in [
        ("fluxlabMagnetDiameter", "3.2 mm", "Physical N35 magnet diameter; screening prototype, not force-qualified"),
        ("fluxlabPocketDiametralClearance", "0.2 mm", "Retained total diametral clearance: pocket diameter minus magnet diameter"),
        ("fluxlabMagnetLength", "1.5 mm", "Physical axial magnet thickness; retains the original face gap"),
    ]:
        if d.userParameters.itemByName(name):
            raise RuntimeError("Revision parameters already exist; inspect the working copy instead of repeating")
        d.userParameters.add(name, adsk.core.ValueInput.createByString(value), "mm", comment)
    dimension.expression = "fluxlabMagnetDiameter + fluxlabPocketDiametralClearance"
    for name in ("d364", "d366", "d368", "d370"):
        parameter = d.allParameters.itemByName(name)
        if not parameter or abs(parameter.value * 10 - 1.5) > 1e-7:
            raise RuntimeError("Unexpected magnet length parameter " + name)
        parameter.expression = "fluxlabMagnetLength"
    expected_removed = math.pi * (1.7 ** 2 - 1.1 ** 2) * 1.6
    rows = []
    for b in levers:
        seats = [adsk.core.Cylinder.cast(f.geometry) for f in b.faces]
        seats = [s for s in seats if s and abs(s.radius * 10 - 1.7) < 1e-6]
        removed = before[b.name] - b.volume * 1000
        if len(seats) != 1 or abs(removed - expected_removed) > 0.01:
            raise RuntimeError(f"Unexpected pocket topology/volume in {b.name}: removed {removed}, expected {expected_removed}")
        rows.append({"lever": b.name, "pocketDiameterMm": seats[0].radius * 20, "removedVolumeMm3": removed,
            "pocketOriginMm": [v * 10 for v in seats[0].origin.asArray()]})
    for name in ("Housing", "Steel"):
        if abs(root.bRepBodies.itemByName(name).volume * 1000 - before[name]) > 1e-6:
            raise RuntimeError(name + " unexpectedly changed")
    print(json.dumps({"stage": "pockets", "pockets": rows, "expectedRemovedMm3": expected_removed,
        "priorUnhealthyFeatures": unhealthy_before, "bodyCount": root.bRepBodies.count}))
