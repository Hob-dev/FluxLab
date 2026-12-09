import type { Magnet, Sensor } from "./reference-benchmarks.ts";
import type { SoftMagneticBody } from "./soft-magnetic-materials.ts";
import type { CadAssembly } from "./cad-assembly.ts";
import type { SceneTransforms } from "./motion-simulation.ts";

export const SCENE_HISTORY_LIMIT = 50;

export type SceneHistorySnapshot = {
  magnets: Magnet[];
  softBodies: SoftMagneticBody[];
  cadAssemblies: CadAssembly[];
  sensors: Sensor[];
  motionTargets: SceneTransforms;
  motionSteps: number;
  selectedId: string;
  motionEndpoint: "start" | "end";
};

export type SceneHistory = {
  past: SceneHistorySnapshot[];
  present: SceneHistorySnapshot;
  future: SceneHistorySnapshot[];
};

// State updates are immutable. Reuse unchanged CAD surfaces/physics meshes;
// cloning or JSON-stringifying a whole assembly on every drag would be costly.
// Value comparison also suppresses duplicate TransformControls notifications.
const sameValue = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => sameValue(value, right[index]));
  }
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
};

const sameScene = (left: SceneHistorySnapshot, right: SceneHistorySnapshot) => (
  left.motionSteps === right.motionSteps
  && sameValue(left.magnets, right.magnets)
  && sameValue(left.softBodies, right.softBodies)
  && sameValue(left.cadAssemblies, right.cadAssemblies)
  && sameValue(left.sensors, right.sensors)
  && sameValue(left.motionTargets, right.motionTargets)
);

export const createSceneHistory = (present: SceneHistorySnapshot): SceneHistory => ({ past: [], present, future: [] });

export const recordSceneHistory = (history: SceneHistory, next: SceneHistorySnapshot, dragging = false): SceneHistory => {
  // Keep the pre-drag state until release, then record the final pose once.
  if (dragging) return history;
  if (sameScene(history.present, next)) return { ...history, present: next };
  return {
    past: [...history.past, history.present].slice(-SCENE_HISTORY_LIMIT),
    present: next,
    future: [],
  };
};

export const undoSceneHistory = (history: SceneHistory): SceneHistory => {
  const previous = history.past.at(-1);
  return previous ? {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, SCENE_HISTORY_LIMIT),
  } : history;
};

export const redoSceneHistory = (history: SceneHistory): SceneHistory => {
  const next = history.future[0];
  return next ? {
    past: [...history.past, history.present].slice(-SCENE_HISTORY_LIMIT),
    present: next,
    future: history.future.slice(1),
  } : history;
};
