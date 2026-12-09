import assert from "node:assert/strict";
import { frameLoad, studyTargets, loadCsv, defaultLoadSettings, continuousLoadAngles, type LoadRow } from "./motion-load.ts";
import { rotationOnAxis, type HingeMotion } from "./motion-simulation.ts";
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
  normalizeSceneMotionTargets,
  transformAlongHinge,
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

test("hinge motion keeps its pivot fixed and follows a true circular arc", () => {
  const object = magnet("hinged", [0, 0, 0], [0, 0, 0]);
  const starts = captureSceneTransforms([object]);
  const targets = normalizeSceneMotionTargets([object], {
    hinged: {
      position: [-.4, 0, 2.1],
      rotation: [0, -12.5, 0],
      hinge: { kind: "hinge", pivot: [9.5, 0, 2.9], axis: [0, 4, 0], angleDeg: -12.5 },
    },
  });
  assert.deepEqual(targets.hinged.hinge?.axis, [0, 1, 0]);

  for (const frame of [1, 5, 10, 15, 20]) {
    const moved = objectsAtMotionFrame([object], starts, targets, frame, 20)[0];
    const angle = moved.rotation[1] * Math.PI / 180;
    const pivotAfterTransform: Vec3 = [
      Math.cos(angle) * 9.5 + Math.sin(angle) * 2.9 + moved.position[0],
      moved.position[1],
      -Math.sin(angle) * 9.5 + Math.cos(angle) * 2.9 + moved.position[2],
    ];
    assert.ok(Math.abs(pivotAfterTransform[0] - 9.5) < 1e-10);
    assert.ok(Math.abs(pivotAfterTransform[1]) < 1e-10);
    assert.ok(Math.abs(pivotAfterTransform[2] - 2.9) < 1e-10);
  }

  const direct = transformAlongHinge(starts.hinged, targets.hinged.hinge!, 1);
  const final = objectsAtMotionFrame([object], starts, targets, 20, 20)[0];
  assert.deepEqual(final.position, direct.position);
  assert.deepEqual(final.rotation, direct.rotation);
});

test("flush seating preserves start and rigid lever-magnet alignment through both phases", () => {
  const object = magnet("seated", [0, 0, 0], [0, 0, 0]);
  const starts = captureSceneTransforms([object]);
  const targets = normalizeSceneMotionTargets([object], {
    seated: {
      position: [0, 0, 0], rotation: [0, 12.5, 0],
      hinge: { kind: "hinge", pivot: [9.5, 0, -6.1], axis: [0, 1, 0], angleDeg: 12.5, seatingTranslation: [.310548, 0, -.068847] },
    },
  });
  const hinge = targets.seated.hinge!;
  const first = objectsAtMotionFrame([object], starts, targets, 1, 21)[0];
  assert.deepEqual(first.position, [0, 0, 0]);
  assert.deepEqual(first.rotation, [0, 0, 0]);
  const phaseBoundary = transformAlongHinge(starts.seated, hinge, .8);
  const pureEnd = transformAlongHinge(starts.seated, { ...hinge, seatingTranslation: undefined }, 1);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(phaseBoundary.position[i] - pureEnd.position[i]) < 1e-12);
  for (const frame of [1, 5, 10, 17, 19, 21]) {
    const pose = objectsAtMotionFrame([object], starts, targets, frame, 21)[0];
    const angle = pose.rotation[1] * Math.PI / 180;
    const transformPoint = ([x, y, z]: Vec3) => [
      Math.cos(angle) * x + Math.sin(angle) * z + pose.position[0], y + pose.position[1],
      -Math.sin(angle) * x + Math.cos(angle) * z + pose.position[2],
    ];
    const a = transformPoint([9.5, 0, 0]);
    const b = transformPoint([10.4, 1, -1]);
    assert.ok(Math.abs(Math.hypot(...a.map((value, i) => value - b[i])) - Math.hypot(.9, 1, -1)) < 1e-12);
  }
  const final = objectsAtMotionFrame([object], starts, targets, 21, 21)[0];
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(final.position[i] - pureEnd.position[i] - hinge.seatingTranslation![i]) < 1e-12);
  assert.deepEqual(final.rotation, pureEnd.rotation);
});
test("hinge load uses signed rotation, translated seating pivot, and holds independent objects at START", () => {
  const hinge:HingeMotion={kind:"hinge",pivot:[1,2,3],axis:[0,-1,0],angleDeg:-20,seatingTranslation:[.3,0,0]};
  const settings={...defaultLoadSettings(),target:"west",isolate:true};
  const pose={position:[7,2,1] as Vec3,rotation:[0,0,0] as Vec3,hinge};
  const targets={west:pose,lever:{...pose},east:{...pose,hinge:{...hinge,pivot:[2,0,0] as Vec3}}};
  assert.deepEqual(Object.keys(studyTargets(settings,targets)),["west","lever"]);
  assert.equal(Object.keys(targets).length,3);
  assert.equal(frameLoad(settings,hinge,1,11).restoringSign,1);
  const mid=frameLoad(settings,hinge,5,11);
  assert.equal(mid.angle,-10);
  assert.deepEqual(mid.request.pivot_mm,hinge.pivot);
  const end=frameLoad(settings,hinge,11,11);
  assert.deepEqual(end.request.pivot_mm,[1.3,2,3]);
  assert.equal(end.phase,"seating");
  assert.equal(end.restoringSign,null);
  assert.throws(()=>frameLoad({...settings,axis:[0,0,0]},undefined,1,2),/nonzero/);
  assert.equal(frameLoad(settings,undefined,1,2).request.pivot_mm,null);
});

test("ordinary motion reports only actual single-axis rotations, handles angle wrapping, and exports units",()=>{
  assert.ok(Math.abs(rotationOnAxis([30,0,0],[30,0,55],[0,0,4])!-55)<1e-9);
  assert.equal(rotationOnAxis([0,0,0],[0,15,20],[0,0,1]),null);
  const r:LoadRow={frame:1,progress:0,phase:"motion",angle:0,restoring:null,validity:"permanent_only",
    load:{target_id:"test",force_n:[0,0,0],axis_torque_nmm:2,method:"permanent_volume",axis:[0,0,1],center_mm:[0,0,0],
      pivot_mm:[0,0,0],centroid_torque_nmm:[0,0,2],pivot_torque_nmm:[0,0,2]}};
  assert.deepEqual(continuousLoadAngles([r,{...r,angle:160},{...r,angle:-170}]).map(s=>s.angle),[0,160,190]);
  assert.deepEqual(continuousLoadAngles([r,{...r,angle:null}]).map(s=>s.angle),[null,null]);
  assert.match(loadCsv([r]),/axis_torque_Nmm/);
  assert.match(loadCsv([r]),/"2","","permanent_volume"/);
});
