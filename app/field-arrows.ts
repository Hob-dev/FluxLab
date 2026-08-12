import type { Vec3 } from "./reference-benchmarks.ts";

export type FieldArrowTransform = {
  origin: Vec3;
  direction: Vec3;
  length: number;
  shaftLength: number;
  headLength: number;
  headWidth: number;
};

export const fieldArrowTransform = (point: Vec3, vector: Vec3, max: number): FieldArrowTransform => {
  const strength = Math.hypot(...vector);
  const direction: Vec3 = strength < 1e-9
    ? [0, 1, 0]
    : vector.map((value) => value / strength) as Vec3;
  const length = 0.00035 + 0.00135 * Math.min(1, strength / Math.max(max, 0.001));
  const headLength = length * 0.28;
  return {
    origin: point.map((value) => value / 1000) as Vec3,
    direction,
    length,
    shaftLength: Math.max(0, length - headLength),
    headLength,
    headWidth: length * 0.16,
  };
};
