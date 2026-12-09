import type { Vec3 } from "./reference-benchmarks.ts";

/** Project/API rotations are SciPy extrinsic xyz: Rz(z) Ry(y) Rx(x).
 * Three.js expresses the identical transform as intrinsic ZYX. Never change
 * stored angles to repair the viewer: backend physics is the existing contract.
 */
export const sceneEulerRadians = ([x,y,z]:Vec3):[number,number,number,"ZYX"] => [
  x*Math.PI/180,y*Math.PI/180,z*Math.PI/180,"ZYX",
];
