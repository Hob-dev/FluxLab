import type { Magnet, Sensor, Vec3 } from "./reference-benchmarks.ts";
import type { SoftMagneticBody } from "./soft-magnetic-materials.ts";

export const DEFAULT_MOTION_STEPS = 20;
export const MIN_MOTION_STEPS = 2;
export const MAX_MOTION_STEPS = 240;

export type MagnetTransform = {
  position: Vec3;
  rotation: Vec3;
};

export type MagnetTransforms = Record<string, MagnetTransform>;
export type SceneTransforms = MagnetTransforms;

type Transformable = Pick<Magnet | SoftMagneticBody | Sensor, "id" | "position" | "rotation">;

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

export const captureSceneTransforms = (objects: Transformable[]): SceneTransforms => Object.fromEntries(
  objects.map((object) => [object.id, {
    position: cloneVec3(object.position),
    rotation: cloneVec3(object.rotation),
  }]),
);

export const captureMagnetTransforms = (magnets: Magnet[]): MagnetTransforms => captureSceneTransforms(magnets);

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

export const normalizeSceneMotionTargets = (
  objects: Transformable[],
  value: unknown,
): SceneTransforms => {
  const records = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return Object.fromEntries(objects.map((object) => {
    const record = records[object.id] && typeof records[object.id] === "object"
      ? records[object.id] as Partial<MagnetTransform>
      : {};
    return [object.id, {
      position: normalizedVec3(record.position, object.position),
      rotation: normalizedVec3(record.rotation, object.rotation),
    }];
  }));
};

const interpolateVec3 = (start: Vec3, end: Vec3, progress: number): Vec3 => start.map(
  (value, index) => value + (end[index] - value) * progress,
) as Vec3;

export const objectsAtMotionFrame = <T extends Transformable>(
  objects: T[],
  starts: SceneTransforms,
  targets: SceneTransforms,
  frame: number,
  steps: number,
): T[] => {
  const normalizedSteps = normalizeMotionSteps(steps);
  const normalizedFrame = Math.min(normalizedSteps, Math.max(1, Math.round(frame)));
  const progress = (normalizedFrame - 1) / (normalizedSteps - 1);
  return objects.map((object) => {
    const start = starts[object.id];
    if (!start) return object;
    const target = targets[object.id] ?? start;
    return {
      ...object,
      position: interpolateVec3(start.position, target.position, progress),
      rotation: interpolateVec3(start.rotation, target.rotation, progress),
    };
  });
};

export const magnetsAtMotionFrame = (
  magnets: Magnet[],
  starts: MagnetTransforms,
  targets: MagnetTransforms,
  frame: number,
  steps: number,
) => objectsAtMotionFrame(magnets, starts, targets, frame, steps);
