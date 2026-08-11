import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_MATERIAL_SETTINGS } from "./magnet-materials.ts";
import {
  captureMagnetTransforms,
  captureSceneTransforms,
  magnetsAtMotionFrame,
  objectsAtMotionFrame,
  MAX_MOTION_STEPS,
  MIN_MOTION_STEPS,
  normalizeMotionSteps,
  normalizeMotionTargets,
} from "./motion-simulation.ts";
import { normalizeSoftBody } from "./soft-magnetic-materials.ts";
import type { Magnet, Sensor, Vec3 } from "./reference-benchmarks.ts";

const magnet = (id: string, position: [number, number, number], rotation: [number, number, number]): Magnet => ({
  id,
  name: id,
  shape: "cuboid",
  position,
  rotation,
  dimensions: [2, 2, 1],
  remanence: 1200,
  ...DEFAULT_MATERIAL_SETTINGS,
  polarity: 1,
  visible: true,
});

test("motion frame 1 preserves every start and the final frame reaches every target", () => {
  const magnets = [magnet("a", [0, 0, 0], [0, 0, 0]), magnet("b", [5, 2, -1], [0, 20, 0])];
  const starts = captureMagnetTransforms(magnets);
  const targets = normalizeMotionTargets(magnets, {
    a: { position: [19, -4, 2], rotation: [0, 180, 360] },
    b: { position: [-5, 8, 3], rotation: [90, -20, 45] },
  });

  const first = magnetsAtMotionFrame(magnets, starts, targets, 1, 20);
  const final = magnetsAtMotionFrame(magnets, starts, targets, 20, 20);

  assert.deepEqual(first.map((item) => item.position), [[0, 0, 0], [5, 2, -1]]);
  assert.deepEqual(first.map((item) => item.rotation), [[0, 0, 0], [0, 20, 0]]);
  assert.deepEqual(final.map((item) => item.position), [[19, -4, 2], [-5, 8, 3]]);
  assert.deepEqual(final.map((item) => item.rotation), [[0, 180, 360], [90, -20, 45]]);
});

test("intermediate frames use the same linear progress for position and Euler rotation", () => {
  const magnets = [magnet("a", [0, 0, 0], [0, 0, 0])];
  const starts = captureMagnetTransforms(magnets);
  const targets = normalizeMotionTargets(magnets, {
    a: { position: [19, 38, -19], rotation: [190, 95, -190] },
  });

  const tenth = magnetsAtMotionFrame(magnets, starts, targets, 10, 20)[0];
  assert.deepEqual(tenth.position, [9, 18, -9]);
  assert.deepEqual(tenth.rotation, [90, 45, -90]);
});

test("motion import normalization clamps steps and rejects malformed target vectors", () => {
  const magnets = [magnet("a", [1, 2, 3], [4, 5, 6])];
  const targets = normalizeMotionTargets(magnets, {
    a: { position: [9, "bad", 7], rotation: [10, 20, 30] },
    missing: { position: [1, 1, 1], rotation: [1, 1, 1] },
  });

  assert.deepEqual(targets, { a: { position: [1, 2, 3], rotation: [10, 20, 30] } });
  assert.equal(normalizeMotionSteps(1), MIN_MOTION_STEPS);
  assert.equal(normalizeMotionSteps(999), MAX_MOTION_STEPS);
  assert.equal(normalizeMotionSteps("not-a-number"), 20);
});

test("permanent magnets, soft plates, and sensors share the same motion interpolation", () => {
  const hardMagnet = magnet("magnet-1", [0, 0, 2], [0, 0, 0]);
  const softBody = normalizeSoftBody({ id: "plate-1", position: [0, 0, 0], rotation: [0, 0, 0] });
  const sensor: Sensor = {
    id: "sensor-1",
    name: "Moving probe",
    position: [1, 0, -2],
    rotation: [0, 0, 0],
    model: "tmag5170-a1",
    hallRange: 50,
  };
  const starts = captureSceneTransforms([hardMagnet, softBody, sensor]);
  const targets = {
    ...starts,
    "plate-1": { position: [4, 2, 1] as Vec3, rotation: [0, 45, 90] as Vec3 },
    "sensor-1": { position: [3, 4, 2] as Vec3, rotation: [30, 60, 90] as Vec3 },
  };
  const [middle] = objectsAtMotionFrame([softBody], starts, targets, 2, 3);
  const [movingSensor] = objectsAtMotionFrame([sensor], starts, targets, 2, 3);
  assert.deepEqual(middle.position, [2, 1, 0.5]);
  assert.deepEqual(middle.rotation, [0, 22.5, 45]);
  assert.deepEqual(movingSensor.position, [2, 2, 0]);
  assert.deepEqual(movingSensor.rotation, [15, 30, 45]);
});
