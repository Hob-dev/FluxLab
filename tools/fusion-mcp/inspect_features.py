"""Read-only feature/constraint inventory for the magnet pocket revision."""
import json
import adsk.core
import adsk.fusion


def run(_context: str):
    d = adsk.fusion.Design.cast(adsk.core.Application.get().activeProduct)
    sketches = []
    features = []
    for c in d.allComponents:
        for s in c.sketches:
            circles = []
            for circle in s.sketchCurves.sketchCircles:
                center = s.sketchToModelSpace(circle.centerSketchPoint.geometry)
                circles.append({"radiusMm": circle.radius * 10, "centerMm": [x * 10 for x in center.asArray()], "isConstruction": circle.isConstruction})
            dimensions = [{"name": dim.parameter.name, "expression": dim.parameter.expression, "type": dim.objectType} for dim in s.sketchDimensions]
            sketches.append({"name": s.name, "circles": circles, "dimensions": dimensions})
        for f in c.features.extrudeFeatures:
            features.append({"name": f.name, "operation": int(f.operation),
                "bodies": [b.name for b in f.bodies]})
    print(json.dumps({"sketches": sketches, "extrudes": features}))
