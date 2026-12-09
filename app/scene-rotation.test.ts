import test from "node:test";
import assert from "node:assert/strict";
import { Euler, Object3D, Vector3 } from "three";
import { sceneEulerRadians } from "./scene-rotation.ts";
import { transformAlongHinge } from "./motion-simulation.ts";
import type { Vec3 } from "./reference-benchmarks.ts";

const radians = (value:number) => value*Math.PI/180;
// Independent explicit scene-axis rotations, matching the API's Rz Ry Rx.
const backendRotate = ([x,y,z]:Vec3,angles:Vec3):Vec3 => {
  const [a,b,c]=angles.map(radians);
  [y,z]=[Math.cos(a)*y-Math.sin(a)*z,Math.sin(a)*y+Math.cos(a)*z];
  [x,z]=[Math.cos(b)*x+Math.sin(b)*z,-Math.sin(b)*x+Math.cos(b)*z];
  [x,y]=[Math.cos(c)*x-Math.sin(c)*y,Math.sin(c)*x+Math.cos(c)*y];
  return [x,y,z];
};
const close = (actual:number[],expected:number[]) => actual.forEach((value,i) =>
  assert.ok(Math.abs(value-expected[i])<1e-12,`${actual} != ${expected}`));
const basis:Vec3[] = [[1,0,0],[0,1,0],[0,0,1]];

test("viewport Euler order matches the unchanged backend rotation contract",()=>{
  for(const angles of [[90,0,90],[25,-30,40],[-44,12,108],[0,90,180],[180,90,0],[-90,-20,63]] as Vec3[])
    for(const vector of basis)
      close(new Vector3(...vector).applyEuler(new Euler(...sceneEulerRadians(angles))).toArray(),backendRotate(vector,angles));
});

test("world gizmo rotation serializes back to the same scene transform",()=>{
  const object=new Object3D();
  object.rotation.fromArray(sceneEulerRadians([25,-30,40]));
  object.rotateOnWorldAxis(new Vector3(.2,.7,.1).normalize(),radians(17));
  const saved=[object.rotation.x,object.rotation.y,object.rotation.z].map(value=>value*180/Math.PI) as Vec3;
  for(const vector of basis)
    close(new Vector3(...vector).applyQuaternion(object.quaternion).toArray(),backendRotate(vector,saved));
});

test("mixed-axis hinge composes a world rotation using the backend convention",()=>{
  const start={position:[3,4,5] as Vec3,rotation:[20,-30,40] as Vec3};
  const axis=new Vector3(.2,.7,.1).normalize();
  const result=transformAlongHinge(start,{kind:"hinge",pivot:[1,2,3],axis:axis.toArray() as Vec3,angleDeg:17},.4);
  for(const vector of basis) {
    const expected=new Vector3(...backendRotate(vector,start.rotation)).applyAxisAngle(axis,radians(17*.4)).toArray();
    close(backendRotate(vector,result.rotation),expected);
  }
});
