import type { Magnet, Sensor, Vec3 } from "./reference-benchmarks.ts";
import type { SceneTransforms } from "./motion-simulation.ts";
import type { DualHallSwitchState } from "./sensor-models.ts";
import type { SoftMagneticBody } from "./soft-magnetic-materials.ts";
import type { CadAssembly } from "./cad-assembly.ts";

export type BenchmarkWorkspaceSnapshot = {
  magnets: Magnet[];
  softBodies: SoftMagneticBody[];
  cadAssemblies: CadAssembly[];
  sensors: Sensor[];
  selectedId: string;
  plane: "xy" | "xz" | "yz";
  planeOffset: number;
  showLines: boolean;
  showArrows: boolean;
  showMeshDebug: boolean;
  showSensitiveAxes: boolean;
  transformMode: "translate" | "rotate";
  translationSnapMm: number;
  rotationSnapDeg: number;
  motionEndpoint: "start" | "end";
  motionTargets: SceneTransforms;
  motionSteps: number;
  switchStates: Record<string, boolean>;
  dualSwitchStates: Record<string, DualHallSwitchState>;
  referenceExample: string | null;
};

const cloneVec3 = (value: Vec3): Vec3 => [...value] as Vec3;

const cloneMotionTargets = (targets: SceneTransforms): SceneTransforms => Object.fromEntries(
  Object.entries(targets).map(([id, target]) => [id, {
    position: cloneVec3(target.position),
    rotation: cloneVec3(target.rotation),
  }]),
);

export function cloneBenchmarkWorkspace(state: BenchmarkWorkspaceSnapshot): BenchmarkWorkspaceSnapshot {
  return {
    ...state,
    magnets: state.magnets.map((magnet) => ({
      ...magnet,
      position: cloneVec3(magnet.position),
      rotation: cloneVec3(magnet.rotation),
      dimensions: [...magnet.dimensions],
    })),
    softBodies: state.softBodies.map((body) => ({
      ...body,
      position: cloneVec3(body.position),
      rotation: cloneVec3(body.rotation),
      dimensions: cloneVec3(body.dimensions),
    })),
    cadAssemblies: structuredClone(state.cadAssemblies),
    sensors: state.sensors.map((sensor) => ({
      ...sensor,
      position: cloneVec3(sensor.position),
      rotation: cloneVec3(sensor.rotation),
      hallRanges: sensor.hallRanges ? [...sensor.hallRanges] : undefined,
    })),
    motionTargets: cloneMotionTargets(state.motionTargets),
    switchStates: { ...state.switchStates },
    dualSwitchStates: Object.fromEntries(
      Object.entries(state.dualSwitchStates).map(([id, sensorState]) => [id, { ...sensorState }]),
    ),
  };
}
