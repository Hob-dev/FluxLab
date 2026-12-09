import assert from "node:assert/strict";
import test from "node:test";

import { pasteSceneClipboard, type SceneClipboard } from "./scene-clipboard.ts";

const magnetClipboard: SceneClipboard = {
  kind: "magnet",
  object: {
    id: "magnet-1",
    name: "Rotor",
    shape: "cuboid",
    position: [1, 2, 3],
    rotation: [4, 5, 6],
    dimensions: [2, 1, 1.5],
    remanence: 1195,
    materialId: "custom",
    gradeId: "custom",
    remanenceBand: "average",
    temperatureC: 20,
    polarity: 1,
    visible: true,
  },
  target: { position: [5, 6, 7], rotation: [8, 9, 10] },
};

test("pasting a scene object creates a new identity and offsets both motion endpoints", () => {
  const pasted = pasteSceneClipboard(magnetClipboard, "magnet-new", ["Rotor", "Rotor copy"]);
  assert.equal(pasted.kind, "magnet");
  assert.equal(pasted.object.id, "magnet-new");
  assert.equal(pasted.object.name, "Rotor copy 2");
  assert.deepEqual(pasted.object.position, [3, 2, 3]);
  assert.deepEqual(pasted.target.position, [7, 6, 7]);
  assert.deepEqual(pasted.object.rotation, [4, 5, 6]);
  assert.deepEqual(pasted.target.rotation, [8, 9, 10]);
});

test("pasting does not mutate the clipboard source", () => {
  pasteSceneClipboard(magnetClipboard, "magnet-new", []);
  assert.equal(magnetClipboard.object.id, "magnet-1");
  assert.equal(magnetClipboard.object.name, "Rotor");
  assert.deepEqual(magnetClipboard.object.position, [1, 2, 3]);
  assert.deepEqual(magnetClipboard.target.position, [5, 6, 7]);
});

test("pasting a hinged magnet moves its pivot with both endpoints",()=>{
  const src = structuredClone(magnetClipboard);
  src.target.hinge={kind:"hinge",pivot:[3,2,1],axis:[0,1,0],angleDeg:12.5};
  const copy=pasteSceneClipboard(src,"shifted",[],4);
  assert.deepEqual(copy.target.hinge?.pivot,[7,2,1]);
  assert.deepEqual(src.target.hinge.pivot,[3,2,1]);
});

test("a caller can cascade repeated pastes without changing rotation", () => {
  const pasted = pasteSceneClipboard(magnetClipboard, "magnet-third", [], 6);
  assert.deepEqual(pasted.object.position, [7, 2, 3]);
  assert.deepEqual(pasted.target.position, [11, 6, 7]);
  assert.deepEqual(pasted.object.rotation, magnetClipboard.object.rotation);
});
