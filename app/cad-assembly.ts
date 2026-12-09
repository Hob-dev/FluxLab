import {
  DEFAULT_MATERIAL_SETTINGS,
  materialRemanence,
  normalizeMaterialSettings,
} from "./magnet-materials.ts";
import type { MaterialSettings } from "./magnet-materials.ts";
import {
  DEFAULT_SOFT_MATERIAL,
  getSoftMaterial,
} from "./soft-magnetic-materials.ts";
import type { SoftMagneticBody } from "./soft-magnetic-materials.ts";
import type { Vec3 } from "./reference-benchmarks.ts";

export type CadBodyRole = "nonmagnetic" | "permanent_magnet" | "soft_magnetic" | "ignored";
export type CadTriangle = [number, number, number];
export type CadTetrahedron = [number, number, number, number];

export type CadSurfaceMesh = {
  vertices: Vec3[];
  triangles: CadTriangle[];
};

export type CadPhysicsMesh = {
  vertices: Vec3[];
  tetrahedra: CadTetrahedron[];
  cellCount: number;
};

// Optional portable physical geometry for the CPU solver. Display meshes and
// editable object transforms remain unchanged. The worker validates a snapshot
// against the displayed envelope before using it.
export type CadSolverGeometry =
  | { kind: "cylinder"; centerMm: Vec3; axis: Vec3; diameterMm: number; heightMm: number }
  | { kind: "step"; text: string; originMm: Vec3 };

export type CadMagnetProperties = MaterialSettings & {
  remanence: number;
  polarity: 1 | -1;
  magnetizationDirection: Vec3;
};

export type CadSoftMaterialProperties = Pick<SoftMagneticBody,
  | "materialId"
  | "relativePermeability"
  | "saturationReferenceT"
  | "coercivityAm"
  | "referenceTemperatureC"
  | "sourceName"
  | "sourceUrl"
  | "notes"
>;

export type CadBody = {
  id: string;
  assemblyId: string;
  sourceId: string;
  sourceFileName: string;
  name: string;
  position: Vec3;
  rotation: Vec3;
  boundsMm: { minimum: Vec3; maximum: Vec3; dimensions: Vec3 };
  volumeMm3: number;
  color: string;
  role: CadBodyRole;
  structuralMaterialId: string;
  visible: boolean;
  surfaceMesh: CadSurfaceMesh;
  solverGeometry?: CadSolverGeometry;
  physicsMeshes: { preview: CadPhysicsMesh; refined: CadPhysicsMesh };
  magnet: CadMagnetProperties;
  softMaterial: CadSoftMaterialProperties;
  diagnostics: {
    closed: boolean;
    openEdgeCount: number;
    triangleCount: number;
    previewCellCount: number;
    refinedCellCount: number;
  };
};

export type CadAssembly = {
  id: string;
  name: string;
  sourceFileName: string;
  sourceFormat: "step";
  sourceSha256: string;
  unit: "mm";
  importedAt: string;
  mesher: string;
  boundsMm: { minimum: Vec3; maximum: Vec3; dimensions: Vec3 };
  warnings: string[];
  bodies: CadBody[];
};

export type CadStructuralMaterial = {
  id: string;
  name: string;
  description: string;
  color: string;
};

export const CAD_STRUCTURAL_MATERIALS: CadStructuralMaterial[] = [
  { id: "abs", name: "ABS plastic", description: "Nonmagnetic structural plastic; excluded from the static magnetic solve.", color: "#d7d9dc" },
  { id: "pla", name: "PLA plastic", description: "Nonmagnetic structural plastic; excluded from the static magnetic solve.", color: "#d7ddd4" },
  { id: "petg", name: "PETG plastic", description: "Nonmagnetic structural plastic; excluded from the static magnetic solve.", color: "#d2dbdf" },
  { id: "aluminum", name: "Aluminum", description: "Treated as nonmagnetic for FluxLab's static-field model; eddy currents are not simulated.", color: "#aeb7bc" },
  { id: "brass", name: "Brass", description: "Treated as nonmagnetic for FluxLab's static-field model.", color: "#c5a45b" },
  { id: "custom-nonmagnetic", name: "Other nonmagnetic", description: "Rendered for geometry and spacing but excluded from the magnetic solve.", color: "#adb5b2" },
];

type ImportedCadBody = {
  source_id?: unknown;
  name?: unknown;
  position?: unknown;
  rotation?: unknown;
  bounds_mm?: unknown;
  volume_mm3?: unknown;
  color_rgba?: unknown;
  surface_mesh?: unknown;
  physics_meshes?: unknown;
  diagnostics?: unknown;
};

type ImportedCadAssembly = {
  file_name?: unknown;
  format?: unknown;
  unit?: unknown;
  sha256?: unknown;
  bounds_mm?: unknown;
  bodies?: unknown;
  warnings?: unknown;
  mesher?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  value !== null && typeof value === "object" && !Array.isArray(value)
);

const finite = (value: unknown, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

const vec3 = (value: unknown, fallback: Vec3 = [0, 0, 0]): Vec3 => (
  Array.isArray(value) && value.length === 3 && value.every((item) => Number.isFinite(Number(item)))
    ? value.map(Number) as Vec3
    : [...fallback] as Vec3
);

const indexedTuples = <T extends number[]>(
  value: unknown,
  size: number,
  vertexCount: number,
  label: string,
): T[] => {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value.map((item, index) => {
    if (!Array.isArray(item) || item.length !== size) throw new Error(`${label} ${index + 1} has an invalid size.`);
    const tuple = item.map(Number);
    if (!tuple.every((entry) => Number.isInteger(entry) && entry >= 0 && entry < vertexCount)) {
      throw new Error(`${label} ${index + 1} references an invalid vertex.`);
    }
    return tuple as T;
  });
};

const vertices = (value: unknown, label: string): Vec3[] => {
  if (!Array.isArray(value)) throw new Error(`${label} vertices must be an array.`);
  const parsed = value.map((point) => vec3(point, [Number.NaN, Number.NaN, Number.NaN]));
  if (parsed.some((point) => point.some((component) => !Number.isFinite(component)))) {
    throw new Error(`${label} contains a non-finite vertex.`);
  }
  return parsed;
};

const bounds = (value: unknown) => {
  const record = isRecord(value) ? value : {};
  return {
    minimum: vec3(record.minimum),
    maximum: vec3(record.maximum),
    dimensions: vec3(record.dimensions),
  };
};

const colorFromRgba = (value: unknown) => {
  if (!Array.isArray(value) || value.length < 3) return CAD_STRUCTURAL_MATERIALS[0].color;
  const [red, green, blue] = value.slice(0, 3).map((entry) => Math.max(0, Math.min(255, Math.round(finite(entry)))));
  return `#${[red, green, blue].map((entry) => entry.toString(16).padStart(2, "0")).join("")}`;
};

const parseSurface = (value: unknown, name: string): CadSurfaceMesh => {
  if (!isRecord(value)) throw new Error(`${name} has no surface mesh.`);
  const parsedVertices = vertices(value.vertices, `${name} surface`);
  return {
    vertices: parsedVertices,
    triangles: indexedTuples<CadTriangle>(value.triangles, 3, parsedVertices.length, `${name} triangle`),
  };
};

const parsePhysics = (value: unknown, name: string, quality: string): CadPhysicsMesh => {
  if (!isRecord(value)) throw new Error(`${name} has no ${quality} physics mesh.`);
  const parsedVertices = vertices(value.vertices, `${name} ${quality}`);
  const tetrahedra = indexedTuples<CadTetrahedron>(value.tetrahedra, 4, parsedVertices.length, `${name} ${quality} cell`);
  return { vertices: parsedVertices, tetrahedra, cellCount: tetrahedra.length };
};

const defaultSoftMaterial = (): CadSoftMaterialProperties => ({
  materialId: DEFAULT_SOFT_MATERIAL.id,
  relativePermeability: DEFAULT_SOFT_MATERIAL.relativePermeability,
  saturationReferenceT: DEFAULT_SOFT_MATERIAL.saturationReferenceT,
  coercivityAm: DEFAULT_SOFT_MATERIAL.coercivityAm,
  referenceTemperatureC: DEFAULT_SOFT_MATERIAL.referenceTemperatureC,
  sourceName: DEFAULT_SOFT_MATERIAL.sourceName,
  sourceUrl: DEFAULT_SOFT_MATERIAL.sourceUrl,
  notes: DEFAULT_SOFT_MATERIAL.limitations,
});

export const cadSoftMaterialProperties = (materialId: string): CadSoftMaterialProperties => {
  const material = getSoftMaterial(materialId) ?? DEFAULT_SOFT_MATERIAL;
  return {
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

export const cadMagnetProperties = (
  settings: Partial<MaterialSettings> = DEFAULT_MATERIAL_SETTINGS,
  overrides: Partial<CadMagnetProperties> = {},
): CadMagnetProperties => {
  const normalized = normalizeMaterialSettings(settings);
  return {
    ...normalized,
    remanence: Number(materialRemanence(normalized, overrides.remanence).toFixed(3)),
    polarity: overrides.polarity === -1 ? -1 : 1,
    magnetizationDirection: vec3(overrides.magnetizationDirection, [0, 0, 1]),
  };
};

export const applyCadMagnetMaterial = (body: CadBody, settings: Partial<MaterialSettings>): CadBody => ({
  ...body,
  magnet: cadMagnetProperties(
    { ...body.magnet, ...settings },
    {
      polarity: body.magnet.polarity,
      magnetizationDirection: body.magnet.magnetizationDirection,
    },
  ),
});

export const applyCadSoftMaterial = (body: CadBody, materialId: string): CadBody => ({
  ...body,
  softMaterial: cadSoftMaterialProperties(materialId),
});

export const applyCadStructuralMaterial = (body: CadBody, materialId: string): CadBody => {
  const material = CAD_STRUCTURAL_MATERIALS.find((candidate) => candidate.id === materialId)
    ?? CAD_STRUCTURAL_MATERIALS[0];
  return { ...body, structuralMaterialId: material.id, color: material.color };
};

export const parseCadImportResponse = (value: unknown): CadAssembly => {
  if (!isRecord(value)) throw new Error("CAD import response must be an object.");
  const source = value as ImportedCadAssembly;
  if (source.format !== "step" || source.unit !== "mm") throw new Error("CAD import must return a millimetre STEP assembly.");
  if (!Array.isArray(source.bodies) || source.bodies.length === 0) throw new Error("The STEP assembly contains no bodies.");
  const assemblyId = `cad-assembly-${crypto.randomUUID()}`;
  const sourceFileName = typeof source.file_name === "string" ? source.file_name : "assembly.step";
  const softMaterial = defaultSoftMaterial();
  const bodies = source.bodies.map((raw, index): CadBody => {
    const imported = isRecord(raw) ? raw as ImportedCadBody : {};
    const name = typeof imported.name === "string" && imported.name.trim() ? imported.name.trim() : `Body ${index + 1}`;
    const physics = isRecord(imported.physics_meshes) ? imported.physics_meshes : {};
    const diagnostic = isRecord(imported.diagnostics) ? imported.diagnostics : {};
    const structural = CAD_STRUCTURAL_MATERIALS[0];
    return {
      id: `cad-body-${crypto.randomUUID()}`,
      assemblyId,
      sourceId: typeof imported.source_id === "string" ? imported.source_id : `${assemblyId}-body-${index + 1}`,
      sourceFileName,
      name,
      position: vec3(imported.position),
      rotation: vec3(imported.rotation),
      boundsMm: bounds(imported.bounds_mm),
      volumeMm3: Math.max(0, finite(imported.volume_mm3)),
      color: colorFromRgba(imported.color_rgba) || structural.color,
      role: "nonmagnetic",
      structuralMaterialId: structural.id,
      visible: true,
      surfaceMesh: parseSurface(imported.surface_mesh, name),
      physicsMeshes: {
        preview: parsePhysics(physics.preview, name, "preview"),
        refined: parsePhysics(physics.refined, name, "refined"),
      },
      magnet: cadMagnetProperties(),
      softMaterial: { ...softMaterial },
      diagnostics: {
        closed: diagnostic.closed === true,
        openEdgeCount: Math.max(0, Math.round(finite(diagnostic.open_edge_count))),
        triangleCount: Math.max(0, Math.round(finite(diagnostic.triangle_count))),
        previewCellCount: Math.max(0, Math.round(finite(diagnostic.preview_cell_count))),
        refinedCellCount: Math.max(0, Math.round(finite(diagnostic.refined_cell_count))),
      },
    };
  });
  return {
    id: assemblyId,
    name: sourceFileName.replace(/\.(?:stp|step)$/i, "") || "CAD assembly",
    sourceFileName,
    sourceFormat: "step",
    sourceSha256: typeof source.sha256 === "string" ? source.sha256 : "",
    unit: "mm",
    importedAt: new Date().toISOString(),
    mesher: typeof source.mesher === "string" ? source.mesher : "Gmsh / OpenCASCADE",
    boundsMm: bounds(source.bounds_mm),
    warnings: Array.isArray(source.warnings) ? source.warnings.filter((warning): warning is string => typeof warning === "string") : [],
    bodies,
  };
};

const normalizedRole = (value: unknown): CadBodyRole => (
  value === "permanent_magnet" || value === "soft_magnetic" || value === "ignored" ? value : "nonmagnetic"
);

const normalizeSolverGeometry = (value: unknown): CadSolverGeometry | undefined => {
  if (!isRecord(value)) return undefined;
  if (value.kind === "step" && typeof value.text === "string" && value.text.length <= 10_000_000 && value.text.trimStart().startsWith("ISO-10303-21;")) {
    return { kind: "step", text: value.text, originMm: vec3(value.originMm) };
  }
  if (value.kind === "cylinder" && Number.isFinite(Number(value.diameterMm)) && Number.isFinite(Number(value.heightMm)) && Number(value.diameterMm) > 0 && Number(value.heightMm) > 0) {
    const axis = vec3(value.axis, [0, 0, 1]);
    const length = Math.hypot(...axis);
    if (length > 1e-12) return { kind: "cylinder", centerMm: vec3(value.centerMm), axis: axis.map((item) => item / length) as Vec3,
      diameterMm: Number(value.diameterMm), heightMm: Number(value.heightMm) };
  }
  return undefined;
};

export const normalizeProjectCadAssemblies = (value: unknown): CadAssembly[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate, assemblyIndex) => {
    if (!isRecord(candidate) || !Array.isArray(candidate.bodies)) return [];
    const id = typeof candidate.id === "string" ? candidate.id : `cad-assembly-imported-${assemblyIndex + 1}`;
    const sourceFileName = typeof candidate.sourceFileName === "string" ? candidate.sourceFileName : "assembly.step";
    const bodies = candidate.bodies.flatMap((rawBody, bodyIndex): CadBody[] => {
      if (!isRecord(rawBody)) return [];
      try {
        const surface = parseSurface(rawBody.surfaceMesh, `CAD body ${bodyIndex + 1}`);
        const physics = isRecord(rawBody.physicsMeshes) ? rawBody.physicsMeshes : {};
        const magnetSettings = normalizeMaterialSettings(isRecord(rawBody.magnet) ? rawBody.magnet : {});
        const soft = isRecord(rawBody.softMaterial) ? rawBody.softMaterial : {};
        const preset = getSoftMaterial(soft.materialId) ?? DEFAULT_SOFT_MATERIAL;
        const structural = CAD_STRUCTURAL_MATERIALS.find((material) => material.id === rawBody.structuralMaterialId)
          ?? CAD_STRUCTURAL_MATERIALS[0];
        const solverGeometry = normalizeSolverGeometry(rawBody.solverGeometry);
        return [{
          id: typeof rawBody.id === "string" ? rawBody.id : `cad-body-imported-${assemblyIndex + 1}-${bodyIndex + 1}`,
          assemblyId: id,
          sourceId: typeof rawBody.sourceId === "string" ? rawBody.sourceId : `${id}-body-${bodyIndex + 1}`,
          sourceFileName,
          name: typeof rawBody.name === "string" ? rawBody.name : `Body ${bodyIndex + 1}`,
          position: vec3(rawBody.position),
          rotation: vec3(rawBody.rotation),
          boundsMm: bounds(rawBody.boundsMm),
          volumeMm3: Math.max(0, finite(rawBody.volumeMm3)),
          color: typeof rawBody.color === "string" ? rawBody.color : structural.color,
          role: normalizedRole(rawBody.role),
          structuralMaterialId: structural.id,
          visible: rawBody.visible !== false,
          surfaceMesh: surface,
          ...(solverGeometry ? { solverGeometry } : {}),
          physicsMeshes: {
            preview: parsePhysics(physics.preview, `CAD body ${bodyIndex + 1}`, "preview"),
            refined: parsePhysics(physics.refined, `CAD body ${bodyIndex + 1}`, "refined"),
          },
          magnet: cadMagnetProperties(magnetSettings, isRecord(rawBody.magnet) ? rawBody.magnet : {}),
          softMaterial: {
            materialId: typeof soft.materialId === "string" ? soft.materialId : preset.id,
            relativePermeability: Math.max(1, finite(soft.relativePermeability, preset.relativePermeability)),
            saturationReferenceT: Math.max(0.001, finite(soft.saturationReferenceT, preset.saturationReferenceT)),
            coercivityAm: Math.max(0, finite(soft.coercivityAm, preset.coercivityAm)),
            referenceTemperatureC: finite(soft.referenceTemperatureC, preset.referenceTemperatureC),
            sourceName: typeof soft.sourceName === "string" ? soft.sourceName : preset.sourceName,
            sourceUrl: typeof soft.sourceUrl === "string" ? soft.sourceUrl : preset.sourceUrl,
            notes: typeof soft.notes === "string" ? soft.notes : preset.limitations,
          },
          diagnostics: isRecord(rawBody.diagnostics) ? {
            closed: rawBody.diagnostics.closed === true,
            openEdgeCount: Math.max(0, Math.round(finite(rawBody.diagnostics.openEdgeCount))),
            triangleCount: Math.max(0, Math.round(finite(rawBody.diagnostics.triangleCount, surface.triangles.length))),
            previewCellCount: Math.max(0, Math.round(finite(rawBody.diagnostics.previewCellCount))),
            refinedCellCount: Math.max(0, Math.round(finite(rawBody.diagnostics.refinedCellCount))),
          } : {
            closed: true,
            openEdgeCount: 0,
            triangleCount: surface.triangles.length,
            previewCellCount: parsePhysics(physics.preview, `CAD body ${bodyIndex + 1}`, "preview").cellCount,
            refinedCellCount: parsePhysics(physics.refined, `CAD body ${bodyIndex + 1}`, "refined").cellCount,
          },
        }];
      } catch {
        return [];
      }
    });
    if (bodies.length === 0) return [];
    return [{
      id,
      name: typeof candidate.name === "string" ? candidate.name : sourceFileName.replace(/\.(?:stp|step)$/i, ""),
      sourceFileName,
      sourceFormat: "step" as const,
      sourceSha256: typeof candidate.sourceSha256 === "string" ? candidate.sourceSha256 : "",
      unit: "mm" as const,
      importedAt: typeof candidate.importedAt === "string" ? candidate.importedAt : "",
      mesher: typeof candidate.mesher === "string" ? candidate.mesher : "Gmsh / OpenCASCADE",
      boundsMm: bounds(candidate.boundsMm),
      warnings: Array.isArray(candidate.warnings) ? candidate.warnings.filter((warning): warning is string => typeof warning === "string") : [],
      bodies,
    }];
  });
};

export const flattenCadBodies = (assemblies: CadAssembly[]) => assemblies.flatMap((assembly) => assembly.bodies);

export const updateCadBody = (
  assemblies: CadAssembly[],
  bodyId: string,
  update: Partial<CadBody> | ((body: CadBody) => CadBody),
): CadAssembly[] => assemblies.map((assembly) => ({
  ...assembly,
  bodies: assembly.bodies.map((body) => body.id === bodyId
    ? typeof update === "function" ? update(body) : { ...body, ...update }
    : body),
}));

export const removeCadBody = (assemblies: CadAssembly[], bodyId: string): CadAssembly[] => assemblies
  .map((assembly) => ({ ...assembly, bodies: assembly.bodies.filter((body) => body.id !== bodyId) }))
  .filter((assembly) => assembly.bodies.length > 0);

export const cadBodyColor = (body: CadBody) => {
  if (body.role === "permanent_magnet") return "#b34b48";
  if (body.role === "soft_magnetic") return "#6f7b78";
  if (body.role === "ignored") return "#8d9693";
  return body.color;
};
