import assert from "node:assert/strict";
import test from "node:test";

import { cloneBenchmarkWorkspace, type BenchmarkWorkspaceSnapshot } from "./benchmark-session.ts";

const workspace = (): BenchmarkWorkspaceSnapshot => ({
  magnets: [{
    id: "magnet-1",
    name: "Original magnet",
    shape: "cuboid",
    position: [1, 2, 3],
    rotation: [4, 5, 6],
    dimensions: [7, 8, 9],
    remanence: 1200,
    materialId: "custom",
    gradeId: "legacy",
    remanenceBand: "average",
    temperatureC: 20,
    polarity: 1,
    visible: true,
  }],
  softBodies: [{
    id: "plate-1",
    name: "Original plate",
    shape: "plate",
    position: [10, 11, 12],
    rotation: [13, 14, 15],
    dimensions: [16, 17, 18],
    materialId: "custom-linear",
    relativePermeability: 100,
    saturationReferenceT: 1.5,
    coercivityAm: 80,
    referenceTemperatureC: 20,
    sourceName: "test",
    sourceUrl: "https://example.com",
    notes: "fixture",
    visible: true,
  }],
  cadAssemblies: [],
  sensors: [{
    id: "sensor-1",
    name: "Original sensor",
    position: [19, 20, 21],
    rotation: [22, 23, 24],
    model: "tmag5170-a1",
    hallRange: 25,
    hallRanges: [25, 50, 100],
  }],
  selectedId: "plate-1",
  plane: "yz",
  planeOffset: 2.5,
  showLines: false,
  showArrows: true,
  showMeshDebug: true,
  showSensitiveAxes: true,
  transformMode: "rotate",
  translationSnapMm: 1.25,
  rotationSnapDeg: 7.5,
  motionEndpoint: "end",
  motionTargets: {
    "magnet-1": { position: [25, 26, 27], rotation: [28, 29, 30] },
  },
  motionSteps: 37,
  switchStates: { "switch-1": true },
  dualSwitchStates: { "dual-1": { positive: true, negative: false } },
  referenceExample: null,
});

test("benchmark workspace snapshots deeply isolate restorable state", () => {
  const original = workspace();
  const snapshot = cloneBenchmarkWorkspace(original);

  original.magnets[0].position[0] = 999;
  original.softBodies[0].dimensions[1] = 999;
  original.sensors[0].hallRanges![2] = 25;
  original.motionTargets["magnet-1"].rotation[2] = 999;
  original.dualSwitchStates["dual-1"].positive = false;

  assert.deepEqual(snapshot.magnets[0].position, [1, 2, 3]);
  assert.deepEqual(snapshot.softBodies[0].dimensions, [16, 17, 18]);
  assert.deepEqual(snapshot.sensors[0].hallRanges, [25, 50, 100]);
  assert.deepEqual(snapshot.motionTargets["magnet-1"].rotation, [28, 29, 30]);
  assert.deepEqual(snapshot.dualSwitchStates["dual-1"], { positive: true, negative: false });

  const restored = cloneBenchmarkWorkspace(snapshot);
  restored.magnets[0].dimensions[0] = 999;
  assert.deepEqual(snapshot.magnets[0].dimensions, [7, 8, 9]);
});
