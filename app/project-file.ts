import {
  materialRemanence,
  normalizeMaterialSettings,
} from "./magnet-materials.ts";
import {
  normalizeDrv5055Supply,
  normalizeHallRange,
  normalizeSensorPackageVariant,
  normalizeSensorModel,
  normalizeTmag5170Ranges,
} from "./sensor-models.ts";
import {
  normalizeMotionSteps,
  normalizeSceneMotionTargets,
  objectsAtMotionFrame,
} from "./motion-simulation.ts";
import {
  normalizeProjectSoftBodies,
} from "./soft-magnetic-materials.ts";
import {
  flattenCadBodies,
  normalizeProjectCadAssemblies,
} from "./cad-assembly.ts";
import type { Magnet, Sensor } from "./reference-benchmarks.ts";
import type { SceneTransforms } from "./motion-simulation.ts";
import type { SoftMagneticBody } from "./soft-magnetic-materials.ts";
import type { CadAssembly } from "./cad-assembly.ts";

export const PROJECT_FILE_VERSION = 8;
export const DEFAULT_TRANSLATION_SNAP_MM = 0.5;
export const DEFAULT_ROTATION_SNAP_DEG = 5;
export const DEFAULT_PROJECT_NAME = "Untitled";
export const MAX_PROJECT_NAME_LENGTH = 80;

export type ProjectPlane = "xy" | "xz" | "yz";

export type FluxLabProjectFile = {
  version: typeof PROJECT_FILE_VERSION;
  projectId?: string;
  name: string;
  savedAt?: string;
  magnets: Magnet[];
  softBodies: SoftMagneticBody[];
  cadAssemblies: CadAssembly[];
  sensors: Sensor[];
  view: {
    plane: ProjectPlane;
    planeOffset: number;
    translationSnapMm: number;
    rotationSnapDeg: number;
  };
  motion: {
    steps: number;
    targets: SceneTransforms;
  };
  reference?: { id: string };
};

export type FluxLabProjectState = Omit<FluxLabProjectFile, "version"> & {
  sourceVersion: number | null;
};

type ProjectSource = {
  version?: unknown;
  projectId?: unknown;
  name?: unknown;
  savedAt?: unknown;
  magnets?: unknown;
  softBodies?: unknown;
  cadAssemblies?: unknown;
  sensors?: unknown;
  sensor?: unknown;
  sensorEnabled?: unknown;
  view?: unknown;
  motion?: unknown;
  reference?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  value !== null && typeof value === "object" && !Array.isArray(value)
);

const finiteNumber = (value: unknown, fallback: number) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
};

const normalizePlane = (value: unknown): ProjectPlane => (
  value === "xz" || value === "yz" ? value : "xy"
);

export const createProjectId = () => {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  return `project-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

export const normalizeProjectId = (value: unknown) => (
  typeof value === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(value) ? value : null
);

export const normalizeProjectName = (value: unknown, fallback = DEFAULT_PROJECT_NAME) => {
  const normalizedFallback = typeof fallback === "string" && fallback.trim()
    ? fallback.trim().replace(/\s+/g, " ")
    : DEFAULT_PROJECT_NAME;
  if (typeof value !== "string") return normalizedFallback.slice(0, MAX_PROJECT_NAME_LENGTH);
  const withoutExtension = value.trim().replace(/\s+/g, " ").replace(/(?:\.fluxlab(?:\.json)?|\.json)$/i, "").trim();
  return (withoutExtension || normalizedFallback).slice(0, MAX_PROJECT_NAME_LENGTH).trim() || DEFAULT_PROJECT_NAME;
};

export const projectNameFromFileName = (fileName: string) => normalizeProjectName(
  fileName.replace(/^.*[\\/]/, ""),
);

export const projectDownloadFileName = (projectName: string) => {
  const safeName = normalizeProjectName(projectName)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
    .replace(/[. ]+$/g, "")
    .trim();
  return `${safeName || DEFAULT_PROJECT_NAME}.fluxlab`;
};

export const normalizeProjectSavedAt = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

export const normalizeTranslationSnapMm = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_TRANSLATION_SNAP_MM;
  return Math.min(100, Math.max(0.01, numeric));
};

export const normalizeRotationSnapDeg = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_ROTATION_SNAP_DEG;
  return Math.min(180, Math.max(0.1, numeric));
};

export function createFluxLabProject({
  projectId,
  projectName,
  savedAt,
  magnets,
  softBodies,
  cadAssemblies = [],
  sensors,
  plane,
  planeOffset,
  translationSnapMm,
  rotationSnapDeg,
  motionSteps,
  motionTargets,
  motionStarts,
  referenceId,
}: {
  projectId?: string | null;
  projectName: string;
  savedAt?: string | null;
  magnets: Magnet[];
  softBodies: SoftMagneticBody[];
  cadAssemblies?: CadAssembly[];
  sensors: Sensor[];
  plane: ProjectPlane;
  planeOffset: number;
  translationSnapMm: number;
  rotationSnapDeg: number;
  motionSteps: number;
  motionTargets: SceneTransforms;
  motionStarts?: SceneTransforms | null;
  referenceId?: string | null;
}): FluxLabProjectFile {
  const projectMagnets = motionStarts
    ? objectsAtMotionFrame(magnets, motionStarts, motionTargets, 1, motionSteps)
    : magnets;
  const projectSoftBodies = motionStarts
    ? objectsAtMotionFrame(softBodies, motionStarts, motionTargets, 1, motionSteps)
    : softBodies;
  const startCadBodies = motionStarts
    ? objectsAtMotionFrame(flattenCadBodies(cadAssemblies), motionStarts, motionTargets, 1, motionSteps)
    : flattenCadBodies(cadAssemblies);
  const cadBodyById = new Map(startCadBodies.map((body) => [body.id, body]));
  const projectCadAssemblies = cadAssemblies.map((assembly) => ({
    ...assembly,
    bodies: assembly.bodies.map((body) => cadBodyById.get(body.id) ?? body),
  }));
  const normalizedSavedAt = normalizeProjectSavedAt(savedAt);
  const normalizedProjectId = normalizeProjectId(projectId);

  return {
    version: PROJECT_FILE_VERSION,
    ...(normalizedProjectId ? { projectId: normalizedProjectId } : {}),
    name: normalizeProjectName(projectName),
    ...(normalizedSavedAt ? { savedAt: normalizedSavedAt } : {}),
    magnets: projectMagnets,
    softBodies: projectSoftBodies,
    cadAssemblies: projectCadAssemblies,
    sensors,
    view: {
      plane,
      planeOffset,
      translationSnapMm: normalizeTranslationSnapMm(translationSnapMm),
      rotationSnapDeg: normalizeRotationSnapDeg(rotationSnapDeg),
    },
    motion: {
      steps: normalizeMotionSteps(motionSteps),
      targets: motionTargets,
    },
    ...(referenceId ? { reference: { id: referenceId } } : {}),
  };
}

export function parseFluxLabProject(value: unknown, fallbackName = DEFAULT_PROJECT_NAME): FluxLabProjectState {
  if (!isRecord(value)) throw new Error("Project root must be an object.");
  const project = value as ProjectSource;
  if (!Array.isArray(project.magnets)) throw new Error("Project magnets must be an array.");

  const importedSensorRecords = Array.isArray(project.sensors)
    ? project.sensors
    : isRecord(project.sensor) && project.sensorEnabled !== false
      ? [{ id: "sensor-1", name: "Sensor probe 1", ...project.sensor }]
      : [];

  const importedMagnets = project.magnets.map((record) => {
    const magnet = isRecord(record) ? record : {};
    const settings = normalizeMaterialSettings(magnet);
    const legacyRemanence = Number.isFinite(magnet.remanence) ? Number(magnet.remanence) : 1200;
    const shape = magnet.shape === "cuboid" ? "cuboid" : "cylinder";
    return {
      id: typeof magnet.id === "string" ? magnet.id : `magnet-${Date.now()}`,
      name: typeof magnet.name === "string" ? magnet.name : "Magnet",
      shape,
      position: (magnet.position ?? [0, 0, 0]) as Magnet["position"],
      rotation: (magnet.rotation ?? [0, 0, 0]) as Magnet["rotation"],
      dimensions: (magnet.dimensions ?? (shape === "cuboid" ? [5, 4, 3] : [5, 3])) as number[],
      polarity: magnet.polarity === -1 ? -1 : 1,
      visible: magnet.visible !== false,
      ...settings,
      remanence: Number(materialRemanence(settings, legacyRemanence).toFixed(3)),
    } as Magnet;
  });

  const importedSoftBodies = normalizeProjectSoftBodies(project);
  const importedCadAssemblies = normalizeProjectCadAssemblies(project.cadAssemblies);
  const importedSensors = importedSensorRecords.map((record) => {
    const sensor = isRecord(record) ? record : {};
    const model = normalizeSensorModel(sensor.model);
    const packageVariant = normalizeSensorPackageVariant(model, sensor.packageVariant);
    return {
      id: typeof sensor.id === "string" ? sensor.id : `sensor-${Date.now()}`,
      name: typeof sensor.name === "string" ? sensor.name : "Sensor probe",
      position: (sensor.position ?? [0, 0, -4]) as Sensor["position"],
      rotation: (sensor.rotation ?? [0, 0, 0]) as Sensor["rotation"],
      model,
      ...(packageVariant ? { packageVariant } : {}),
      hallRange: normalizeHallRange(model, sensor.hallRange),
      ...(model === "tmag5170-a1" ? {
        hallRanges: normalizeTmag5170Ranges(sensor.hallRanges, sensor.hallRange),
      } : {}),
      ...(model === "drv5055-a3" ? {
        supplyVoltage: normalizeDrv5055Supply(sensor.supplyVoltage),
      } : {}),
    } as Sensor;
  });

  const view = isRecord(project.view) ? project.view : {};
  const motion = isRecord(project.motion) ? project.motion : {};
  const reference = isRecord(project.reference) ? project.reference : {};
  const objects = [...importedMagnets, ...importedSoftBodies, ...flattenCadBodies(importedCadAssemblies), ...importedSensors];
  const sourceVersion = Number(project.version);
  const savedAt = normalizeProjectSavedAt(project.savedAt);
  const projectId = normalizeProjectId(project.projectId);

  return {
    sourceVersion: Number.isFinite(sourceVersion) ? sourceVersion : null,
    ...(projectId ? { projectId } : {}),
    name: normalizeProjectName(project.name, fallbackName),
    ...(savedAt ? { savedAt } : {}),
    magnets: importedMagnets,
    softBodies: importedSoftBodies,
    cadAssemblies: importedCadAssemblies,
    sensors: importedSensors,
    view: {
      plane: normalizePlane(view.plane),
      planeOffset: finiteNumber(view.planeOffset, 0),
      translationSnapMm: normalizeTranslationSnapMm(view.translationSnapMm),
      rotationSnapDeg: normalizeRotationSnapDeg(view.rotationSnapDeg),
    },
    motion: {
      steps: normalizeMotionSteps(motion.steps),
      targets: normalizeSceneMotionTargets(objects, motion.targets),
    },
    ...(typeof reference.id === "string" ? { reference: { id: reference.id } } : {}),
  };
}

export const parseFluxLabProjectJson = (text: string, fallbackName = DEFAULT_PROJECT_NAME) => (
  parseFluxLabProject(JSON.parse(text), fallbackName)
);
