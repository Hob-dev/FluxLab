"""Read-only exact BRep interference check at the imported starting pose."""
import json
import adsk.core
import adsk.fusion


def run(_context: str):
    app = adsk.core.Application.get()
    design = adsk.fusion.Design.cast(app.activeProduct)
    if not design or not design.userParameters.itemByName("fluxlabMagnetDiameter"):
        raise RuntimeError("Prototype is not active")
    entities = adsk.core.ObjectCollection.create()
    for body in design.rootComponent.bRepBodies:
        entities.add(body)
    results = design.analyzeInterference(design.createInterferenceInput(entities))
    if results is None:
        raise RuntimeError("Interference analysis did not return results")
    rows = []
    for result in results:
        volume = result.interferenceBody.volume * 1000
        rows.append({"one": result.entityOne.name, "two": result.entityTwo.name, "volumeMm3": volume})
    print(json.dumps({"bodyCount": entities.count, "interferences": rows,
        "note": "Starting-pose exact BRep intersections only. No contact, strength, or swept-volume certification."}))
