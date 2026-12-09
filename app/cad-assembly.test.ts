import assert from "node:assert/strict";
import test from "node:test";

import {
  applyCadMagnetMaterial,
  applyCadSoftMaterial,
  applyCadStructuralMaterial,
  flattenCadBodies,
  normalizeProjectCadAssemblies,
  parseCadImportResponse,
  updateCadBody,
} from "./cad-assembly.ts";

const tetraVertices = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

const importedResponse = {
  file_name: "Keyboard Assembly.step",
  format: "step",
  unit: "mm",
  sha256: "a".repeat(64),
  mesher: "Gmsh test",
  bounds_mm: { minimum: [0, 0, 0], maximum: [10, 10, 10], dimensions: [10, 10, 10] },
  warnings: [],
  bodies: [{
    source_id: "body-1",
    name: "Magnet pocket",
    position: [5, 5, 5],
    rotation: [0, 0, 0],
    bounds_mm: { minimum: [0, 0, 0], maximum: [10, 10, 10], dimensions: [10, 10, 10] },
    volume_mm3: 1 / 6,
    color_rgba: [100, 120, 140, 255],
    surface_mesh: {
      vertices: tetraVertices,
      triangles: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]],
    },
    physics_meshes: {
      preview: { vertices: tetraVertices, tetrahedra: [[0, 1, 2, 3]], cell_count: 1 },
      refined: { vertices: tetraVertices, tetrahedra: [[0, 1, 2, 3]], cell_count: 1 },
    },
    diagnostics: {
      closed: true,
      open_edge_count: 0,
      triangle_count: 4,
      preview_cell_count: 1,
      refined_cell_count: 1,
    },
  }],
};

test("STEP response creates a nonmagnetic assembly with safe mesh indices", () => {
  const assembly = parseCadImportResponse(importedResponse);
  assert.equal(assembly.name, "Keyboard Assembly");
  assert.equal(assembly.bodies.length, 1);
  assert.equal(assembly.bodies[0].role, "nonmagnetic");
  assert.equal(assembly.bodies[0].structuralMaterialId, "abs");
  assert.equal(assembly.bodies[0].surfaceMesh.triangles.length, 4);
  assert.equal(assembly.bodies[0].physicsMeshes.preview.cellCount, 1);
  assert.equal(assembly.bodies[0].magnet.gradeId, "N35");
});

test("CAD body role material helpers retain geometry", () => {
  const assembly = parseCadImportResponse(importedResponse);
  const body = assembly.bodies[0];
  const magnet = applyCadMagnetMaterial(body, {
    materialId: "ndfeb-sintered",
    gradeId: "N52",
    remanenceBand: "high",
    temperatureC: 35,
  });
  const steel = applyCadSoftMaterial(magnet, "cartech-electrical-iron");
  const plastic = applyCadStructuralMaterial(steel, "petg");
  assert.equal(magnet.magnet.gradeId, "N52");
  assert.ok(magnet.magnet.remanence > 0);
  assert.equal(steel.softMaterial.materialId, "cartech-electrical-iron");
  assert.equal(plastic.structuralMaterialId, "petg");
  assert.strictEqual(plastic.surfaceMesh, body.surfaceMesh);
});

test("CAD assemblies round-trip and update one body immutably", () => {
  const original = parseCadImportResponse(importedResponse);
  const restored = normalizeProjectCadAssemblies(JSON.parse(JSON.stringify([original])));
  assert.equal(restored.length, 1);
  assert.equal(restored[0].bodies[0].sourceId, "body-1");
  assert.equal(restored[0].bodies[0].surfaceMesh.triangles.length, 4);
  const updated = updateCadBody(restored, restored[0].bodies[0].id, { role: "permanent_magnet" });
  assert.equal(flattenCadBodies(updated)[0].role, "permanent_magnet");
  assert.equal(flattenCadBodies(restored)[0].role, "nonmagnetic");
});

test("invalid mesh indices reject an import instead of corrupting the scene", () => {
  const invalid = structuredClone(importedResponse);
  invalid.bodies[0].surface_mesh.triangles[0] = [0, 2, 99];
  assert.throws(() => parseCadImportResponse(invalid), /invalid vertex/);
});

test("optional exact CPU geometry round-trips without changing visible transforms", () => {
  const assembly = parseCadImportResponse(importedResponse);
  const body = assembly.bodies[0];
  body.solverGeometry = { kind: "cylinder", centerMm: [1,2,3], axis: [0,1,0], diameterMm: 3.2, heightMm: 1.5 };
  let restored = normalizeProjectCadAssemblies(JSON.parse(JSON.stringify([assembly])))[0].bodies[0];
  assert.deepEqual(restored.solverGeometry, body.solverGeometry);
  assert.deepEqual(restored.position, body.position);
  assert.deepEqual(restored.rotation, body.rotation);
  body.solverGeometry = { kind: "step", text: "ISO-10303-21;\nEND-ISO-10303-21;", originMm: [1,2,3] };
  restored = normalizeProjectCadAssemblies(JSON.parse(JSON.stringify([assembly])))[0].bodies[0];
  assert.deepEqual(restored.solverGeometry, body.solverGeometry);
  const invalid = JSON.parse(JSON.stringify([assembly]));
  invalid[0].bodies[0].solverGeometry = { kind: "step", text: "not a STEP file", originMm: [0,0,0] };
  assert.equal(normalizeProjectCadAssemblies(invalid)[0].bodies[0].solverGeometry, undefined);
});
