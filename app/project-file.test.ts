import assert from "node:assert/strict";
import test from "node:test";

import {
  createFluxLabProject,
  normalizeRotationSnapDeg,
  parseFluxLabProjectJson,
  projectDownloadFileName,
  projectNameFromFileName,
} from "./project-file.ts";
import type { Magnet, Sensor } from "./reference-benchmarks.ts";
import type { SceneTransforms } from "./motion-simulation.ts";
import type { SoftMagneticBody } from "./soft-magnetic-materials.ts";
import type { CadAssembly } from "./cad-assembly.ts";

const magnets: Magnet[] = [{
  id: "magnet-round-trip",
  name: "Round-trip N35",
  shape: "cuboid",
  position: [-4, 1, 2],
  rotation: [0, 90, 5],
  dimensions: [2, 2, 1.5],
  remanence: 1195,
  materialId: "ndfeb-sintered",
  gradeId: "N35",
  remanenceBand: "average",
  temperatureC: 20,
  polarity: 1,
  visible: true,
}];

const softBodies: SoftMagneticBody[] = [{
  id: "soft-round-trip",
  name: "Round-trip N87 plate",
  shape: "plate",
  position: [2.25, -1.5, -2.75],
  rotation: [10, 20, 30],
  dimensions: [14, 9, 1.5],
  materialId: "tdk-n87",
  relativePermeability: 2200,
  saturationReferenceT: 0.49,
  coercivityAm: 21,
  referenceTemperatureC: 25,
  sourceName: "TDK SIFERRIT N87 material data",
  sourceUrl: "https://www.tdk-electronics.tdk.com/download/528882/71e02c9d98db96c854bc7b38db8a2643/pdf-n87.pdf",
  notes: "Initial permeability basis; linear response is only valid below the saturation warning threshold.",
  visible: true,
}];

const sensors: Sensor[] = [{
  id: "sensor-tmag5170",
  name: "Three-axis probe",
  position: [0, 0, -4],
  rotation: [0, 0, 0],
  model: "tmag5170-a1",
  hallRange: 50,
  hallRanges: [25, 50, 100],
}, {
  id: "sensor-drv5055",
  name: "Round-trip DRV5055",
  position: [-3.5, 2.25, -4.75],
  rotation: [90, 0, 180],
  model: "drv5055-a3",
  packageVariant: "lpg-to92",
  hallRange: 42,
  supplyVoltage: 3.3,
}];

const cadAssemblies: CadAssembly[] = [{
  id: "cad-assembly-round-trip",
  name: "Fusion switch housing",
  sourceFileName: "switch.step",
  sourceFormat: "step",
  sourceSha256: "a".repeat(64),
  unit: "mm",
  importedAt: "2026-11-12T20:00:00.000Z",
  mesher: "Gmsh test",
  boundsMm: { minimum: [0, 0, 0], maximum: [1, 1, 1], dimensions: [1, 1, 1] },
  warnings: [],
  bodies: [{
    id: "cad-body-round-trip",
    assemblyId: "cad-assembly-round-trip",
    sourceId: "fusion-body-1",
    sourceFileName: "switch.step",
    name: "Imported N35 magnet",
    position: [5, 6, 7],
    rotation: [0, 90, 0],
    boundsMm: { minimum: [0, 0, 0], maximum: [1, 1, 1], dimensions: [1, 1, 1] },
    volumeMm3: 1 / 6,
    color: "#b34b48",
    role: "permanent_magnet",
    structuralMaterialId: "abs",
    visible: true,
    surfaceMesh: {
      vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
      triangles: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]],
    },
    physicsMeshes: {
      preview: { vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], tetrahedra: [[0, 1, 2, 3]], cellCount: 1 },
      refined: { vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], tetrahedra: [[0, 1, 2, 3]], cellCount: 1 },
    },
    magnet: {
      materialId: "ndfeb-sintered",
      gradeId: "N35",
      remanenceBand: "average",
      temperatureC: 20,
      remanence: 1195,
      polarity: 1,
      magnetizationDirection: [0, 0, 1],
    },
    softMaterial: {
      materialId: "cartech-electrical-iron",
      relativePermeability: 3500,
      saturationReferenceT: 2.14,
      coercivityAm: 79.6,
      referenceTemperatureC: 20,
      sourceName: "fixture",
      sourceUrl: "https://example.com",
      notes: "fixture",
    },
    diagnostics: { closed: true, openEdgeCount: 0, triangleCount: 4, previewCellCount: 1, refinedCellCount: 1 },
  }],
}];

const targets: SceneTransforms = {
  "magnet-round-trip": { position: [-2.5, 1.5, 2.5], rotation: [0, 102.5, 5] },
  "soft-round-trip": { position: [4.5, -2.25, -3.25], rotation: [15, 25, 35] },
  "sensor-tmag5170": { position: [0, 0, -4], rotation: [0, 0, 0] },
  "sensor-drv5055": { position: [-1.25, 3.5, -5.25], rotation: [90, 15, 180] },
  "cad-body-round-trip": {
    position: [6, 7, 8],
    rotation: [0, 100, 0],
    hinge: { kind: "hinge", pivot: [5, 6, 9], axis: [0, 1, 0], angleDeg: 10, seatingTranslation: [.31, 0, -.07] },
  },
};

test("version-8 Save/Open round trip preserves imported CAD, soft plates, and the complete scene", () => {
  const saved = createFluxLabProject({
    projectId: "project-round-trip",
    projectName: "Four-magnet switch study",
    savedAt: "2026-08-10T20:42:18.000-07:00",
    magnets,
    softBodies,
    cadAssemblies,
    sensors,
    plane: "yz",
    planeOffset: 2.5,
    translationSnapMm: 0.75,
    rotationSnapDeg: 7.5,
    motionSteps: 17,
    motionTargets: targets,
    referenceId: "tmag5253-slide-by",
  });
  const opened = parseFluxLabProjectJson(JSON.stringify(saved));

  assert.equal(saved.version, 8);
  assert.equal(saved.projectId, "project-round-trip");
  assert.equal(saved.name, "Four-magnet switch study");
  assert.equal(saved.savedAt, "2026-08-11T03:42:18.000Z");
  assert.equal(opened.sourceVersion, 8);
  assert.equal(opened.projectId, "project-round-trip");
  assert.equal(opened.name, "Four-magnet switch study");
  assert.equal(opened.savedAt, "2026-08-11T03:42:18.000Z");
  assert.deepEqual(opened.magnets, magnets);
  assert.deepEqual(opened.softBodies, softBodies);
  assert.deepEqual(opened.cadAssemblies, cadAssemblies);
  assert.deepEqual(opened.sensors, sensors);
  assert.deepEqual(opened.view, {
    plane: "yz",
    planeOffset: 2.5,
    translationSnapMm: 0.75,
    rotationSnapDeg: 7.5,
  });
  assert.deepEqual(opened.motion, { steps: 17, targets });
  assert.deepEqual(opened.reference, { id: "tmag5253-slide-by" });
});

test("opening an older project supplies safe v7 defaults without inventing soft plates", () => {
  const opened = parseFluxLabProjectJson(JSON.stringify({
    version: 6,
    magnets,
    sensor: sensors[0],
    view: { plane: "xz", planeOffset: -1 },
  }), "Legacy fixture");

  assert.equal(opened.sourceVersion, 6);
  assert.equal(opened.projectId, undefined);
  assert.equal(opened.name, "Legacy fixture");
  assert.equal(opened.savedAt, undefined);
  assert.deepEqual(opened.softBodies, []);
  assert.deepEqual(opened.cadAssemblies, []);
  assert.equal(opened.sensors.length, 1);
  assert.equal(opened.view.translationSnapMm, 0.5);
  assert.equal(opened.view.rotationSnapDeg, 5);
  assert.equal(opened.motion.steps, 20);
  assert.deepEqual(opened.motion.targets["magnet-round-trip"].position, magnets[0].position);
});

test("rotation snapping accepts fine increments and clamps unsafe project values", () => {
  assert.equal(normalizeRotationSnapDeg(0.25), 0.25);
  assert.equal(normalizeRotationSnapDeg(0), 0.1);
  assert.equal(normalizeRotationSnapDeg(720), 180);
  assert.equal(normalizeRotationSnapDeg("not-a-number"), 5);
});

test("project names create readable, filesystem-safe FluxLab package filenames", () => {
  assert.equal(projectNameFromFileName("C:\\Projects\\Key switch test.fluxlab.json"), "Key switch test");
  assert.equal(projectNameFromFileName("C:\\Projects\\Key switch test.fluxlab"), "Key switch test");
  assert.equal(projectDownloadFileName("  Key switch: rev / A.json  "), "Key switch- rev - A.fluxlab");
  assert.equal(projectDownloadFileName(".json"), "Untitled.fluxlab");
});
