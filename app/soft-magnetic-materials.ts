import catalog from "../data/soft-magnetic-materials.json" with { type: "json" };
import type { Vec3 } from "./reference-benchmarks";

export type SoftMaterialValidity = "valid" | "near_limit" | "outside_linear_model" | "outside_characterized_curve";

export type SoftMagneticMaterial = {
  id: string;
  name: string;
  shortName: string;
  family: string;
  manufacturer: string;
  condition: string;
  relativePermeability: number;
  permeabilityBasis: string;
  saturationReferenceT: number;
  coercivityAm: number;
  referenceTemperatureC: number;
  heatTreatment: string;
  sourceName: string;
  sourceUrl: string;
  limitations: string;
};

export type SoftMagneticBody = {
  id: string;
  name: string;
  shape: "plate";
  position: Vec3;
  rotation: Vec3;
  dimensions: Vec3;
  materialId: string;
  relativePermeability: number;
  saturationReferenceT: number;
  coercivityAm: number;
  referenceTemperatureC: number;
  sourceName: string;
  sourceUrl: string;
  notes: string;
  visible: boolean;
};

export const SOFT_MAGNETIC_MATERIALS = catalog.materials as SoftMagneticMaterial[];
export const CUSTOM_SOFT_MATERIAL_ID = "custom-linear";
export const DEFAULT_SOFT_MATERIAL = SOFT_MAGNETIC_MATERIALS[1];

export const getSoftMaterial = (id: unknown) =>
  SOFT_MAGNETIC_MATERIALS.find((material) => material.id === id) ?? null;

export const softBodyFromMaterial = (
  material: SoftMagneticMaterial,
  overrides: Partial<SoftMagneticBody> = {},
): SoftMagneticBody => ({
  id: `soft-body-${crypto.randomUUID()}`,
  name: `${material.shortName} plate`,
  shape: "plate",
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  dimensions: [12, 8, 1],
  materialId: material.id,
  relativePermeability: material.relativePermeability,
  saturationReferenceT: material.saturationReferenceT,
  coercivityAm: material.coercivityAm,
  referenceTemperatureC: material.referenceTemperatureC,
  sourceName: material.sourceName,
  sourceUrl: material.sourceUrl,
  notes: material.limitations,
  visible: true,
  ...overrides,
});

const finite = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const vec3 = (value: unknown, fallback: Vec3): Vec3 => Array.isArray(value) && value.length === 3
  ? value.map((item, index) => Math.max(index === 2 ? 0.05 : 0.1, finite(item, fallback[index]))) as Vec3
  : [...fallback] as Vec3;
const transform = (value: unknown, fallback: Vec3): Vec3 => Array.isArray(value) && value.length === 3
  ? value.map((item, index) => finite(item, fallback[index])) as Vec3
  : [...fallback] as Vec3;

export const normalizeSoftBody = (value: Partial<SoftMagneticBody>, index = 0): SoftMagneticBody => {
  const preset = getSoftMaterial(value.materialId) ?? DEFAULT_SOFT_MATERIAL;
  const custom = value.materialId === CUSTOM_SOFT_MATERIAL_ID;
  return softBodyFromMaterial(preset, {
    id: typeof value.id === "string" ? value.id : `soft-body-${Date.now()}-${index}`,
    name: typeof value.name === "string" ? value.name : `${preset.shortName} plate`,
    position: transform(value.position, [0, 0, 0]),
    rotation: transform(value.rotation, [0, 0, 0]),
    dimensions: vec3(value.dimensions, [12, 8, 1]),
    materialId: custom ? CUSTOM_SOFT_MATERIAL_ID : preset.id,
    relativePermeability: Math.max(1, finite(value.relativePermeability, preset.relativePermeability)),
    saturationReferenceT: Math.max(0.001, finite(value.saturationReferenceT, preset.saturationReferenceT)),
    coercivityAm: Math.max(0, finite(value.coercivityAm, preset.coercivityAm)),
    referenceTemperatureC: finite(value.referenceTemperatureC, preset.referenceTemperatureC),
    sourceName: typeof value.sourceName === "string" ? value.sourceName : preset.sourceName,
    sourceUrl: typeof value.sourceUrl === "string" ? value.sourceUrl : preset.sourceUrl,
    notes: typeof value.notes === "string" ? value.notes : preset.limitations,
    visible: value.visible !== false,
  });
};

export const applySoftMaterial = (body: SoftMagneticBody, materialId: string): SoftMagneticBody => {
  if (materialId === CUSTOM_SOFT_MATERIAL_ID) return { ...body, materialId };
  const material = getSoftMaterial(materialId) ?? DEFAULT_SOFT_MATERIAL;
  return {
    ...body,
    materialId: material.id,
    relativePermeability: material.relativePermeability,
    saturationReferenceT: material.saturationReferenceT,
    coercivityAm: material.coercivityAm,
    referenceTemperatureC: material.referenceTemperatureC,
    sourceName: material.sourceName,
    sourceUrl: material.sourceUrl,
    notes: material.limitations,
  };
};

export const normalizeProjectSoftBodies = (project: { softBodies?: unknown }): SoftMagneticBody[] =>
  Array.isArray(project.softBodies)
    ? project.softBodies.map((body, index) => normalizeSoftBody(body as Partial<SoftMagneticBody>, index))
    : [];
