import type { Magnet, Vec3 } from "./reference-benchmarks.ts";

export const DEFAULT_MOTION_STEPS = 20;
export const MIN_MOTION_STEPS = 2;
export const MAX_MOTION_STEPS = 240;

export type MagnetTransform = {
  position: Vec3;
  rotation: Vec3;
};

export type MagnetTransforms = Record<string, MagnetTransform>;

const cloneVec3 = (value: Vec3): Vec3 => [...value] as Vec3;

const normalizedVec3 = (value: unknown, fallback: Vec3): Vec3 => {
  if (!Array.isArray(value) || value.length !== 3) return cloneVec3(fallback);
  const numbers = value.map(Number);
  return numbers.every(Number.isFinite) ? numbers as Vec3 : cloneVec3(fallback);
};

export const normalizeMotionSteps = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_MOTION_STEPS;
  return Math.min(MAX_MOTION_STEPS, Math.max(MIN_MOTION_STEPS, Math.round(numeric)));
};

export const captureMagnetTransforms = (magnets: Magnet[]): MagnetTransforms => Object.fromEntries(
  magnets.map((magnet) => [magnet.id, {
    position: cloneVec3(magnet.position),
    rotation: cloneVec3(magnet.rotation),
  }]),
);

export const normalizeMotionTargets = (magnets: Magnet[], value: unknown): MagnetTransforms => {
  const records = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return Object.fromEntries(magnets.map((magnet) => {
    const record = records[magnet.id] && typeof records[magnet.id] === "object"
      ? records[magnet.id] as Partial<MagnetTransform>
      : {};
    return [magnet.id, {
      position: normalizedVec3(record.position, magnet.position),
      rotation: normalizedVec3(record.rotation, magnet.rotation),
    }];
  }));
};

const interpolateVec3 = (start: Vec3, end: Vec3, progress: number): Vec3 => start.map(
  (value, index) => value + (end[index] - value) * progress,
) as Vec3;

export const magnetsAtMotionFrame = (
  magnets: Magnet[],
  starts: MagnetTransforms,
  targets: MagnetTransforms,
  frame: number,
  steps: number,
) => {
  const normalizedSteps = normalizeMotionSteps(steps);
  const normalizedFrame = Math.min(normalizedSteps, Math.max(1, Math.round(frame)));
  const progress = (normalizedFrame - 1) / (normalizedSteps - 1);
  return magnets.map((magnet) => {
    const start = starts[magnet.id];
    if (!start) return magnet;
    const target = targets[magnet.id] ?? start;
    return {
      ...magnet,
      position: interpolateVec3(start.position, target.position, progress),
      rotation: interpolateVec3(start.rotation, target.rotation, progress),
    };
  });
};
