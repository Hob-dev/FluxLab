import type { Magnet, Sensor, Vec3 } from "./reference-benchmarks.ts";
import type { SoftMagneticBody } from "./soft-magnetic-materials.ts";

export const DEFAULT_MOTION_STEPS = 20;
export const MIN_MOTION_STEPS = 2;
export const MAX_MOTION_STEPS = 240;

export type MagnetTransform = {
  position: Vec3;
  rotation: Vec3;
  hinge?: HingeMotion;
};

export type HingeMotion = {
  kind: "hinge";
  pivot: Vec3;
  axis: Vec3;
  angleDeg: number;
  /** Optional prescribed world-space seating after the rotation; not a fixed hinge. */
  seatingTranslation?: Vec3;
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

const normalizedHinge = (value: unknown): HingeMotion | undefined => {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Partial<HingeMotion>;
  if (candidate.kind !== "hinge") return undefined;
  const pivot = normalizedVec3(candidate.pivot, [Number.NaN, Number.NaN, Number.NaN]);
  const axis = normalizedVec3(candidate.axis, [Number.NaN, Number.NaN, Number.NaN]);
  const length = Math.hypot(...axis);
  const angleDeg = Number(candidate.angleDeg);
  const seating = normalizedVec3(candidate.seatingTranslation, [Number.NaN, Number.NaN, Number.NaN]);
  if (!pivot.every(Number.isFinite) || !Number.isFinite(length) || length <= 1e-9 || !Number.isFinite(angleDeg)) {
    return undefined;
  }
  return {
    kind: "hinge",
    pivot,
    axis: axis.map((component) => component / length) as Vec3,
    angleDeg: Math.max(-180, Math.min(180, angleDeg)),
    ...(seating.every(Number.isFinite) ? { seatingTranslation: seating } : {}),
  };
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
    const hinge = normalizedHinge(record.hinge);
    return [magnet.id, {
      position: normalizedVec3(record.position, magnet.position),
      rotation: normalizedVec3(record.rotation, magnet.rotation),
      ...(hinge ? { hinge } : {}),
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
    const hinge = normalizedHinge(record.hinge);
    return [object.id, {
      position: normalizedVec3(record.position, object.position),
      rotation: normalizedVec3(record.rotation, object.rotation),
      ...(hinge ? { hinge } : {}),
    }];
  }));
};

const interpolateVec3 = (start: Vec3, end: Vec3, progress: number): Vec3 => start.map(
  (value, index) => value + (end[index] - value) * progress,
) as Vec3;

const degrees = (value: number) => value * 180 / Math.PI;
const radians = (value: number) => value * Math.PI / 180;

type Quaternion = [number, number, number, number];

const quaternionMultiply = (left: Quaternion, right: Quaternion): Quaternion => {
  const [lx, ly, lz, lw] = left;
  const [rx, ry, rz, rw] = right;
  return [
    lw * rx + lx * rw + ly * rz - lz * ry,
    lw * ry - lx * rz + ly * rw + lz * rx,
    lw * rz + lx * ry - ly * rx + lz * rw,
    lw * rw - lx * rx - ly * ry - lz * rz,
  ];
};

const quaternionFromEuler = ([xDeg, yDeg, zDeg]: Vec3): Quaternion => {
  const x = radians(xDeg) / 2;
  const y = radians(yDeg) / 2;
  const z = radians(zDeg) / 2;
  const c1 = Math.cos(x); const c2 = Math.cos(y); const c3 = Math.cos(z);
  const s1 = Math.sin(x); const s2 = Math.sin(y); const s3 = Math.sin(z);
  return [
    s1 * c2 * c3 - c1 * s2 * s3,
    c1 * s2 * c3 + s1 * c2 * s3,
    c1 * c2 * s3 - s1 * s2 * c3,
    c1 * c2 * c3 + s1 * s2 * s3,
  ];
};

const eulerFromQuaternion = ([x, y, z, w]: Quaternion): Vec3 => {
  const norm = Math.hypot(x,y,z,w);
  x /= norm; y /= norm; z /= norm; w /= norm;
  const xx = x * x; const yy = y * y; const zz = z * z;
  const xy = x * y; const xz = x * z; const yz = y * z;
  const wx = w * x; const wy = w * y; const wz = w * z;
  const m11 = 1 - 2 * (yy + zz);
  const m21 = 2 * (xy + wz);
  const m31 = 2 * (xz - wy);
  const m22 = 1 - 2 * (xx + zz);
  const m23 = 2 * (yz - wx);
  const m32 = 2 * (yz + wx);
  const m33 = 1 - 2 * (xx + yy);
  const cosY = Math.hypot(m11,m21);
  const yAngle = Math.atan2(-m31,cosY);
  const xAngle = cosY > 1e-12 ? Math.atan2(m32,m33) : Math.atan2(-m23,m22);
  const zAngle = cosY > 1e-12 ? Math.atan2(m21,m11) : 0;
  return [degrees(xAngle), degrees(yAngle), degrees(zAngle)];
};

const rotateAroundAxis = (vector: Vec3, axis: Vec3, angleRad: number): Vec3 => {
  const cosine = Math.cos(angleRad);
  const sine = Math.sin(angleRad);
  const dot = vector[0] * axis[0] + vector[1] * axis[1] + vector[2] * axis[2];
  const cross: Vec3 = [
    axis[1] * vector[2] - axis[2] * vector[1],
    axis[2] * vector[0] - axis[0] * vector[2],
    axis[0] * vector[1] - axis[1] * vector[0],
  ];
  return vector.map((component, index) => (
    component * cosine + cross[index] * sine + axis[index] * dot * (1 - cosine)
  )) as Vec3;
};

/** Signed principal rotation relative to START, only for a genuine rotation
 * about this world axis. No Euler-component subtraction or claimed hinge. */
export function rotationOnAxis(start: Vec3, pose: Vec3, axis: Vec3): number | null {
  const [x,y,z,w] = quaternionFromEuler(start);
  const [a,b,c,d] = quaternionMultiply(quaternionFromEuler(pose),[-x,-y,-z,w]);
  const length = Math.hypot(...axis);
  if (length < 1e-12) return null;
  const u = axis.map(v=>v/length);
  const signed = a*u[0]+b*u[1]+c*u[2];
  if (Math.hypot(a-signed*u[0],b-signed*u[1],c-signed*u[2]) > 1e-8) return null;
  const angle = degrees(2*Math.atan2(signed,d));
  return angle>180 ? angle-360 : angle< -180 ? angle+360 : angle;
}

export const hingePhases = (hinge: HingeMotion, progress: number) => {
  const smooth = (x: number) => x*x*(3-2*x);
  const seated = Boolean(hinge.seatingTranslation && Math.hypot(...hinge.seatingTranslation) > 1e-9);
  return {
    angle: hinge.angleDeg * (seated ? smooth(Math.min(1, progress/.8)) : progress),
    seating: seated ? smooth(Math.max(0, Math.min(1, (progress-.8)/.2))) : 0,
  };
};

export const transformAlongHinge = (
  start: MagnetTransform,
  hinge: HingeMotion,
  progress: number,
): MagnetTransform => {
  if (progress === 0) return { position: cloneVec3(start.position), rotation: cloneVec3(start.rotation), hinge };
  // Leave legacy fixed-hinge interpolation exactly unchanged. A seated target
  // rotates over the first 80%, then closes the rear gap over the final 20%.
  // Both phases ease to rest so there is no endpoint jump or corner in motion.
  const {angle, seating: seatingProgress} = hingePhases(hinge, progress);
  const angleRad = radians(angle);
  const relative = start.position.map((component, index) => component - hinge.pivot[index]) as Vec3;
  const rotated = rotateAroundAxis(relative, hinge.axis, angleRad);
  const halfAngle = angleRad / 2;
  const sine = Math.sin(halfAngle);
  const hingeQuaternion: Quaternion = [
    hinge.axis[0] * sine,
    hinge.axis[1] * sine,
    hinge.axis[2] * sine,
    Math.cos(halfAngle),
  ];
  return {
    position: rotated.map((component, index) => (
      hinge.pivot[index] + component + (hinge.seatingTranslation?.[index] ?? 0) * seatingProgress
    )) as Vec3,
    rotation: eulerFromQuaternion(quaternionMultiply(hingeQuaternion, quaternionFromEuler(start.rotation))),
    hinge,
  };
};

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
    if (target.hinge) {
      const transform = transformAlongHinge(start, target.hinge, progress);
      return { ...object, position: transform.position, rotation: transform.rotation };
    }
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
