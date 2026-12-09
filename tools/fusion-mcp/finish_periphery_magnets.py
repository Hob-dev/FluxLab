"""Remove the clearance allowance from actual magnet solids in the local copy."""
import json
import math
import adsk.core
import adsk.fusion


def run(_context: str):
    app = adsk.core.Application.get()
    d = adsk.fusion.Design.cast(app.activeProduct)
    if not d or app.activeDocument.isSaved or not d.userParameters.itemByName("fluxlabMagnetDiameter"):
        raise RuntimeError("Expected the unsaved parameterized prototype working copy")
    root = d.rootComponent
    faces = []
    centers = {}
    for direction in "NESW":
        body = root.bRepBodies.itemByName("Magnet " + direction)
        cylinders = [f for f in body.faces if adsk.core.Cylinder.cast(f.geometry)]
        if len(cylinders) != 1 or abs(adsk.core.Cylinder.cast(cylinders[0].geometry).radius * 10 - 1.7) > 1e-6:
            raise RuntimeError("Unexpected pre-offset magnet geometry for " + body.name)
        faces.append(cylinders[0])
        centers[body.name] = [(a + b) * 5 for a, b in zip(body.boundingBox.minPoint.asArray(), body.boundingBox.maxPoint.asArray())]
    features = root.features.offsetFacesFeatures
    offset = features.add(features.createInput(faces, adsk.core.ValueInput.createByString("-fluxlabPocketDiametralClearance / 2")))
    if offset:
        offset.name = "FluxLab physical magnets - remove pocket clearance"
    rows = []
    for direction in "NESW":
        body = root.bRepBodies.itemByName("Magnet " + direction)
        cylinders = [adsk.core.Cylinder.cast(f.geometry) for f in body.faces]
        cylinders = [c for c in cylinders if c]
        if len(cylinders) != 1 or abs(cylinders[0].radius * 10 - 1.6) > 1e-6:
            raise RuntimeError("Physical magnet diameter check failed for " + body.name)
        center = [(a + b) * 5 for a, b in zip(body.boundingBox.minPoint.asArray(), body.boundingBox.maxPoint.asArray())]
        if max(abs(a - b) for a, b in zip(center, centers[body.name])) > 1e-6:
            raise RuntimeError("Magnet center moved in " + body.name)
        if abs(body.volume * 1000 - math.pi * 1.6 ** 2 * 1.5) > 1e-4:
            raise RuntimeError("Magnet thickness/volume check failed for " + body.name)
        rows.append({"name": body.name, "diameterMm": cylinders[0].radius * 20, "thicknessMm": 1.5,
            "centerMm": center, "volumeMm3": body.volume * 1000})
    health = []
    for i in range(d.timeline.count):
        entity = d.timeline.item(i).entity
        if entity and hasattr(entity, "healthState") and entity.healthState != adsk.fusion.FeatureHealthStates.HealthyFeatureHealthState:
            health.append({"name": d.timeline.item(i).name, "state": int(entity.healthState), "message": getattr(entity, "errorOrWarningMessage", "")})
    if any(item["name"] != "Fillet1" for item in health):
        raise RuntimeError("New feature health problem: " + json.dumps(health))
    print(json.dumps({"magnets": rows, "unhealthyFeatures": health, "bodyCount": root.bRepBodies.count,
        "originalDocuments": [{"name": doc.name, "modified": doc.isModified} for doc in app.documents if doc.isSaved]}))
