"""Read-only Fusion design inventory before editing the Periphery assembly."""
import json
import adsk.core
import adsk.fusion


def run(_context: str):
    app = adsk.core.Application.get()
    design = adsk.fusion.Design.cast(app.activeProduct)
    if not design:
        raise RuntimeError("Activate the Periphery Fusion design first")
    bodies = []
    for component in design.allComponents:
        for body in component.bRepBodies:
            box = body.boundingBox
            cylinders = []
            for face_index, face in enumerate(body.faces):
                cylinder = adsk.core.Cylinder.cast(face.geometry)
                if cylinder:
                    cylinders.append({"faceIndex": face_index, "radiusMm": cylinder.radius * 10,
                        "originMm": [v * 10 for v in cylinder.origin.asArray()], "axis": cylinder.axis.asArray(), "areaMm2": face.area * 100})
            bodies.append({"name": body.name, "component": component.name, "faces": body.faces.count,
                "volumeMm3": body.volume * 1000,
                "minMm": [v * 10 for v in box.minPoint.asArray()], "maxMm": [v * 10 for v in box.maxPoint.asArray()],
                "cylinders": cylinders})
    parameters = []
    if hasattr(design, "allParameters"):
        for parameter in design.allParameters:
            parameters.append({"name": parameter.name, "expression": parameter.expression, "unit": parameter.unit})
    timeline = [{"index": i, "name": design.timeline.item(i).name,
                 "type": design.timeline.item(i).entity.objectType if design.timeline.item(i).entity else None}
                for i in range(design.timeline.count)]
    print(json.dumps({"document": app.activeDocument.name, "designType": int(design.designType),
        "root": design.rootComponent.name, "bodies": bodies, "parameters": parameters, "timeline": timeline}))
