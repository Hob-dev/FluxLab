"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, Line, OrbitControls, TransformControls } from "@react-three/drei";
import * as THREE from "three";
import { sceneEulerRadians } from "./scene-rotation";
import { ChangeEvent, FormEvent, memo, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  calculateCt130,
  calculateDrv5055,
  calculateTad2141,
  calculateTas8240,
  calculateTmag5133,
  calculateTmag5134,
  calculateTmag5231,
  calculateTmag5253,
  calculateTmag5170,
  calculateTmr2584,
  defaultHallRange,
  defaultSensorPackageVariant,
  getSensorSensitiveAxes,
  Drv5055Range,
  Drv5055SupplyV,
  DualHallSwitchState,
  HallRange,
  normalizeHallRange,
  normalizeTmag5170Ranges,
  normalizeDrv5055Supply,
  resolveSensorDefinition,
  SENSOR_MODELS,
  SensorModelId,
  SensorPackageVariantId,
  Tmag5170Range,
  Tmag5170Ranges,
  Tmag5253Range,
  SensorSensitiveAxis,
} from "./sensor-models";
import {
  DEFAULT_MATERIAL_SETTINGS,
  getGrade,
  getMaterial,
  MAGNET_MATERIALS,
  MagnetMaterialId,
  materialRemanence,
  MaterialSettings,
  normalizeMaterialSettings,
  remanenceAt20C,
  RemanenceBand,
} from "./magnet-materials";
import {
  BenchmarkSample,
  getReferenceBenchmark,
  instantiateReferenceBenchmark,
  Magnet,
  REFERENCE_BENCHMARKS,
  Sensor,
  Shape,
  Vec3,
} from "./reference-benchmarks";
import {
  captureSceneTransforms,
  DEFAULT_MOTION_STEPS,
  MagnetTransform,
  SceneTransforms,
  objectsAtMotionFrame,
  MAX_MOTION_STEPS,
  MIN_MOTION_STEPS,
  normalizeMotionSteps,
  transformAlongHinge,
  rotationOnAxis,
} from "./motion-simulation";
import {
  applySoftMaterial,
  CUSTOM_SOFT_MATERIAL_ID,
  DEFAULT_SOFT_MATERIAL,
  getSoftMaterial,
  SOFT_MAGNETIC_MATERIALS,
  SoftMagneticBody,
  SoftMaterialValidity,
  softBodyFromMaterial,
} from "./soft-magnetic-materials";
import {
  BENCH_CSV_HEADER,
  BenchComparison,
  compareBenchCase,
  groupBenchMeasurements,
  parseBenchCsv,
} from "./bench-validation";
import {
  cloneBenchmarkWorkspace,
} from "./benchmark-session";
import type { BenchmarkWorkspaceSnapshot } from "./benchmark-session";
import {
  createProjectId,
  createFluxLabProject,
  DEFAULT_PROJECT_NAME,
  DEFAULT_ROTATION_SNAP_DEG,
  DEFAULT_TRANSLATION_SNAP_MM,
  normalizeProjectName,
  normalizeRotationSnapDeg,
  normalizeTranslationSnapMm,
  parseFluxLabProject,
  parseFluxLabProjectJson,
  projectDownloadFileName,
  projectNameFromFileName,
} from "./project-file";
import type { FluxLabProjectState } from "./project-file";
import { decodeFluxLabProjectFile, encodeFluxLabProject } from "./project-package";
import {
  checkpointProject,
  connectProjectLibrary,
  disconnectProjectLibrary,
  getLibraryProjects,
  getProjectHistory,
  getProjectLibraryStatus,
  LibraryProject,
  openLibraryProject,
  ProjectLibraryStatus,
  ProjectVersion,
  pushProjectLibrary,
  restoreProjectVersion,
  syncProjectLibrary,
} from "./github-project-library";
import {
  cloneDefaultKeybinds,
  formatKeybind,
  isCurrentKeybindStorage,
  isSafeKeybind,
  keybindStorageValue,
  keybindFromKeyboardEvent,
  keybindMatches,
  keybindsEqual,
  normalizeStoredKeybindSettings,
} from "./keyboard-shortcuts";
import type { KeybindSettings, ShortcutAction } from "./keyboard-shortcuts";
import { buildProjectVersionRows } from "./project-version-history";
import { createSceneHistory, recordSceneHistory, redoSceneHistory, undoSceneHistory } from "./scene-history";
import type { SceneHistory, SceneHistorySnapshot } from "./scene-history";
import { cloneSceneClipboard, pasteSceneClipboard } from "./scene-clipboard";
import type { SceneClipboard } from "./scene-clipboard";
import { fieldArrowTransform } from "./field-arrows";
import {
  createSimulationClientId,
  DEFAULT_PERFORMANCE_SETTINGS,
  readPerformanceSettings,
  writePerformanceSettings,
} from "./performance-settings";
import {
  applyCadMagnetMaterial,
  applyCadSoftMaterial,
  applyCadStructuralMaterial,
  cadBodyColor,
  CAD_STRUCTURAL_MATERIALS,
  flattenCadBodies,
  parseCadImportResponse,
  removeCadBody,
  updateCadBody,
} from "./cad-assembly";
import type { CadAssembly, CadBody, CadBodyRole } from "./cad-assembly";
import { continuousLoadAngles, defaultLoadSettings, frameLoad, studyTargets, type LoadRequest, type LoadRow, type LoadSample, type LoadSettings } from "./motion-load";
import { MotionLoadResults } from "./motion-load-results";

type PlaneData = { points: Vec3[]; vectors: Vec3[]; magnitudes: number[] };
type FluxLabTheme = "light" | "dark";
type SettingsTab = "general" | "viewport" | "keybinds" | "history";
type AddObjectKind = "cylinder" | "cuboid" | "soft-body" | "sensor" | "cad";
type SimulationPurpose = "live" | "motion" | "refine" | "benchmark" | "validation";
type SimulationRequestContext = { client_id: string; sequence: number; purpose: SimulationPurpose; run_id: string };
type SensorField = {
  local: Vec3;
  global: Vec3;
  sample_position: Vec3;
  channel_fields?: Array<{ local: Vec3; global: Vec3; sample_position: Vec3 }>;
};
type Simulation = {
  motion_load?: LoadSample;
  sensor_fields: Record<string, SensorField>;
  plane: PlaneData;
  lines: Vec3[][];
  engine: string;
  soft_material_results: Array<{
    id: string;
    cell_count: number;
    mesh_divisions: Vec3;
    mean_polarization_t: number;
    peak_polarization_t: number;
    saturation_ratio: number;
    validity: SoftMaterialValidity;
    response_model?: { mode: "nonlinear_bh" | "linear_fem" };
    curve_coverage_exceeded_fraction?: number | null;
    curve_coverage_exceeded_volume_fraction?: number | null;
    volume_quadrature_audit?: { maximum_h_am: number; curve_last_h_am: number | null };
    mesh_volume_mm3?: number;
    cad_volume_mm3?: number | null;
    mesh_volume_error_relative?: number | null;
    mesh_volume_check?: "pass" | "fail" | "unavailable";
    convergence_status?: "not_checked";
  }>;
  material_solver: {
    qualification?: string;
    mode: "permanent_only" | "linear_material_response" | "cpu_fem";
    quality: "preview" | "refined";
    cell_count: number;
    solve_ms: number;
    cached_solve_ms: number;
    cache_hit: boolean;
    warnings: string[];
    engine: string;
    timing_threads_bypassed?: boolean;
  };
  diagnostics?: {
    stages_ms: Record<string, number>;
    field_line_cache_hit: boolean;
    request_purpose: string;
    cache_policy: string;
  };
};

declare global {
  interface Window {
    __fluxlabViewportDiagnostics?: () => {
      memory: { geometries: number; textures: number };
      render: { calls: number; triangles: number; points: number; lines: number; frame: number };
      programs: number;
    };
  }
}

type MotionFrame = {
  loadRow?: LoadRow;
  magnets: Magnet[];
  softBodies: SoftMagneticBody[];
  cadBodies: CadBody[];
  sensors: Sensor[];
  simulation: Simulation;
};

const API = process.env.NEXT_PUBLIC_FLUXLAB_API ?? "http://127.0.0.1:8000";
const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  copy: "Copy",
  paste: "Paste",
  addObject: "Add object",
  deleteObject: "Delete object",
  quickSave: "Quick save",
  undo: "Undo",
  redo: "Redo",
};
const ADD_OBJECT_OPTIONS: Array<{
  kind: AddObjectKind;
  mark: string;
  title: string;
  description: string;
}> = [
  { kind: "cylinder", mark: "●", title: "Cylinder magnet", description: "Add a circular permanent magnet polarized along local Z." },
  { kind: "cuboid", mark: "◆", title: "Cuboid magnet", description: "Add a rectangular permanent magnet polarized along local Z." },
  { kind: "soft-body", mark: "▰", title: "Soft magnetic plate", description: "Add a rectangular induced-magnetization material body." },
  { kind: "sensor", mark: "⊹", title: "Sensor probe", description: "Add an independently positioned Hall or TMR sensor." },
  { kind: "cad", mark: "⬡", title: "Fusion / STEP assembly", description: "Import a STEP part or assembly, then assign magnetic roles and materials." },
];
const DISCONNECTED_PROJECT_LIBRARY: ProjectLibraryStatus = {
  connected: false,
  authenticated: false,
  github_login: null,
  repository: null,
  repository_url: null,
  branch: null,
  ahead: 0,
  behind: 0,
};
const defaultRemanence = materialRemanence(DEFAULT_MATERIAL_SETTINGS);

const simulationFailureMessage = (context: string, cause: unknown) => {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return `${context}: the Magpylib service is not reachable. Start it with start-simulator.ps1, then retry.`;
  }
  return `${context}: ${message}`;
};

async function requestSimulation({
  motionLoad,
  magnets,
  softBodies,
  cadBodies,
  sensors,
  plane,
  planeOffset,
  showLines,
  showArrows,
  quality,
  signal,
  requestContext,
  useMechanicalSensorOffsets = true,
}: {
  motionLoad?: LoadRequest;
  magnets: Magnet[];
  softBodies: SoftMagneticBody[];
  cadBodies: CadBody[];
  sensors: Sensor[];
  plane: "xy" | "xz" | "yz";
  planeOffset: number;
  showLines: boolean;
  showArrows: boolean;
  quality: "preview" | "refined";
  signal?: AbortSignal;
  requestContext?: SimulationRequestContext;
  useMechanicalSensorOffsets?: boolean;
}) {
  const response = await fetch(`${API}/api/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      motion_load: motionLoad,
      magnets,
      soft_bodies: softBodies,
      cad_bodies: cadBodies
        .filter((body) => body.visible && (body.role === "permanent_magnet" || body.role === "soft_magnetic"))
        .map((body) => {
          const physicsMesh = body.physicsMeshes[quality];
          return {
            id: body.id,
            sourceId: body.sourceId,
            name: body.name,
            role: body.role,
            position: body.position,
            rotation: body.rotation,
            visible: body.visible,
            boundsDimensions: body.boundsMm.dimensions,
            // Legacy CAD records may have 0 for an unknown volume. Omit that
            // optional diagnostic rather than rejecting otherwise valid scenes.
            cadVolumeMm3: body.volumeMm3 > 0 ? body.volumeMm3 : undefined,
            surfaceVertices: body.surfaceMesh.vertices,
            surfaceTriangles: body.surfaceMesh.triangles,
            solverGeometry: body.solverGeometry,
            physicsVertices: body.role === "soft_magnetic" ? physicsMesh.vertices : [],
            tetrahedra: body.role === "soft_magnetic" ? physicsMesh.tetrahedra : [],
            remanence: body.magnet.remanence,
            polarity: body.magnet.polarity,
            magnetizationDirection: body.magnet.magnetizationDirection,
            ...body.softMaterial,
          };
        }),
      sensors: sensors.map((sensor) => {
        const definition = resolveSensorDefinition(sensor.model, sensor.packageVariant);
        return {
          ...sensor,
          sensing_offset: useMechanicalSensorOffsets ? definition.sensingOffsetMm : [0, 0, 0],
          sensing_offsets: useMechanicalSensorOffsets ? definition.sensingOffsetsMm : undefined,
        };
      }),
      plane,
      plane_offset: planeOffset,
      span: 28,
      resolution: 13,
      field_lines: showLines,
      vector_plane: showArrows,
      material_quality: quality,
      request_context: requestContext,
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    let message = detail;
    try { const parsed=JSON.parse(detail); if (typeof parsed.detail==="string") message=parsed.detail; } catch { /* non-JSON error */ }
    throw new Error(message || `Physics service returned ${response.status}`);
  }
  return response.json() as Promise<Simulation>;
}

async function cancelSimulationRun(clientId: string, runId: string) {
  if (!clientId || !runId) return;
  await fetch(`${API}/api/simulation-jobs/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, run_id: runId }),
  }).catch(() => undefined);
}

type SceneSimulationController = AbortController & { runId?: string };

function abortSceneSimulation(controller: SceneSimulationController | null, clientId: string) {
  controller?.abort();
  if (controller?.runId) void cancelSimulationRun(clientId, controller.runId);
}

const initialMagnets: Magnet[] = [
  {
    id: "magnet-1",
    name: "Rotor magnet A",
    shape: "cylinder",
    position: [-4, 0, 0],
    rotation: [0, 90, 0],
    dimensions: [5, 3],
    remanence: defaultRemanence,
    ...DEFAULT_MATERIAL_SETTINGS,
    polarity: 1,
    visible: true,
  },
  {
    id: "magnet-2",
    name: "Rotor magnet B",
    shape: "cylinder",
    position: [4, 0, 0],
    rotation: [0, -90, 0],
    dimensions: [5, 3],
    remanence: defaultRemanence,
    ...DEFAULT_MATERIAL_SETTINGS,
    polarity: 1,
    visible: true,
  },
];

const initialSensors: Sensor[] = [
  { id: "sensor-1", name: "Sensor probe 1", position: [0, 0, -4], rotation: [0, 0, 0], model: "tmag5170-a1", hallRange: 50, hallRanges: [50, 50, 50], supplyVoltage: 5 },
];

const round = (value: number, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const magnitude = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const rangeLabel = (range: [number, number], unit: string) => range[0] === range[1]
  ? `${round(range[0], 1)} ${unit}`
  : `${round(range[0], 1)}–${round(range[1], 1)} ${unit}`;

function PoleMagnet({ magnet, selected, transformEnabled, onSelect, onTransform, onDraggingChange, transformMode, translationSnapMm, rotationSnapDeg }: {
  magnet: Magnet;
  selected: boolean;
  transformEnabled: boolean;
  onSelect: () => void;
  onTransform: (position: Vec3, rotation: Vec3) => void;
  onDraggingChange: (dragging: boolean) => void;
  transformMode: "translate" | "rotate";
  translationSnapMm: number;
  rotationSnapDeg: number;
}) {
  const group = useRef<THREE.Group>(null);
  const scale = 0.001;
  const rotation = sceneEulerRadians(magnet.rotation);
  const body = magnet.shape === "cylinder" ? (
    <group rotation={[Math.PI / 2, 0, 0]}>
      <mesh position={[0, magnet.dimensions[1] * scale / 4, 0]} onClick={(e) => { e.stopPropagation(); onSelect(); }}>
        <cylinderGeometry args={[magnet.dimensions[0] * scale / 2, magnet.dimensions[0] * scale / 2, magnet.dimensions[1] * scale / 2, 32]} />
        <meshStandardMaterial color={magnet.polarity === 1 ? "#db5f52" : "#3f69c5"} roughness={0.5} />
      </mesh>
      <mesh position={[0, -magnet.dimensions[1] * scale / 4, 0]} onClick={(e) => { e.stopPropagation(); onSelect(); }}>
        <cylinderGeometry args={[magnet.dimensions[0] * scale / 2, magnet.dimensions[0] * scale / 2, magnet.dimensions[1] * scale / 2, 32]} />
        <meshStandardMaterial color={magnet.polarity === 1 ? "#3f69c5" : "#db5f52"} roughness={0.5} />
      </mesh>
    </group>
  ) : (
    <group>
      <mesh position={[0, 0, magnet.dimensions[2] * scale / 4]} onClick={(e) => { e.stopPropagation(); onSelect(); }}>
        <boxGeometry args={[magnet.dimensions[0] * scale, magnet.dimensions[1] * scale, magnet.dimensions[2] * scale / 2]} />
        <meshStandardMaterial color={magnet.polarity === 1 ? "#db5f52" : "#3f69c5"} roughness={0.55} />
      </mesh>
      <mesh position={[0, 0, -magnet.dimensions[2] * scale / 4]} onClick={(e) => { e.stopPropagation(); onSelect(); }}>
        <boxGeometry args={[magnet.dimensions[0] * scale, magnet.dimensions[1] * scale, magnet.dimensions[2] * scale / 2]} />
        <meshStandardMaterial color={magnet.polarity === 1 ? "#3f69c5" : "#db5f52"} roughness={0.55} />
      </mesh>
    </group>
  );

  const content = (
    <group
      ref={group}
      position={magnet.position.map((v) => v * scale) as Vec3}
      rotation={rotation}
      visible={magnet.visible}
    >
      {body}
      {selected && <mesh><boxGeometry args={[0.0065, 0.0065, 0.0065]} /><meshBasicMaterial transparent opacity={0.08} color="#167a5a" /></mesh>}
    </group>
  );

  if (!selected || !transformEnabled) return content;
  return (
    <>
      {content}
      <TransformControls
        object={group}
        mode={transformMode}
        size={1.05}
        translationSnap={translationSnapMm * scale}
        rotationSnap={THREE.MathUtils.degToRad(rotationSnapDeg)}
        onMouseDown={() => onDraggingChange(true)}
        onMouseUp={() => onDraggingChange(false)}
        onObjectChange={() => {
          const p = group.current?.position;
          const r = group.current?.rotation;
          if (p && r) onTransform(
            [p.x / scale, p.y / scale, p.z / scale],
            [THREE.MathUtils.radToDeg(r.x), THREE.MathUtils.radToDeg(r.y), THREE.MathUtils.radToDeg(r.z)],
          );
        }}
      />
    </>
  );
}

function SoftPlateModel({ body, selected, transformEnabled, meshDivisions, showMeshDebug, onSelect, onTransform, onDraggingChange, transformMode, translationSnapMm, rotationSnapDeg }: {
  body: SoftMagneticBody;
  selected: boolean;
  transformEnabled: boolean;
  meshDivisions?: Vec3;
  showMeshDebug: boolean;
  onSelect: () => void;
  onTransform: (position: Vec3, rotation: Vec3) => void;
  onDraggingChange: (dragging: boolean) => void;
  transformMode: "translate" | "rotate";
  translationSnapMm: number;
  rotationSnapDeg: number;
}) {
  const group = useRef<THREE.Group>(null);
  const scale = 0.001;
  const dimensions = body.dimensions.map((value) => value * scale) as Vec3;
  const rotation = sceneEulerRadians(body.rotation);
  const [dx, dy, dz] = dimensions;
  const nx = meshDivisions?.[0];
  const ny = meshDivisions?.[1];
  const nz = meshDivisions?.[2];
  const debugGeometry = useMemo(() => {
    if (!showMeshDebug || nx === undefined || ny === undefined || nz === undefined) return null;
    const segments: number[] = [];
    const add = (from: Vec3, to: Vec3) => segments.push(...from, ...to);
    for (let iy = 0; iy <= ny; iy += 1) for (let iz = 0; iz <= nz; iz += 1) {
      const y = -dy / 2 + dy * iy / ny;
      const z = -dz / 2 + dz * iz / nz;
      add([-dx / 2, y, z], [dx / 2, y, z]);
    }
    for (let ix = 0; ix <= nx; ix += 1) for (let iz = 0; iz <= nz; iz += 1) {
      const x = -dx / 2 + dx * ix / nx;
      const z = -dz / 2 + dz * iz / nz;
      add([x, -dy / 2, z], [x, dy / 2, z]);
    }
    for (let ix = 0; ix <= nx; ix += 1) for (let iy = 0; iy <= ny; iy += 1) {
      const x = -dx / 2 + dx * ix / nx;
      const y = -dy / 2 + dy * iy / ny;
      add([x, y, -dz / 2], [x, y, dz / 2]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
    return geometry;
  }, [dx, dy, dz, nx, ny, nz, showMeshDebug]);
  useEffect(() => () => debugGeometry?.dispose(), [debugGeometry]);
  const selectionGeometry = useMemo(() => {
    if (!selected) return null;
    const box = new THREE.BoxGeometry(dx, dy, dz);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, [selected, dx, dy, dz]);
  useEffect(() => () => selectionGeometry?.dispose(), [selectionGeometry]);
  const content = (
    <group
      ref={group}
      position={body.position.map((value) => value * scale) as Vec3}
      rotation={rotation}
      visible={body.visible}
    >
      <mesh onClick={(event) => { event.stopPropagation(); onSelect(); }}>
        <boxGeometry args={dimensions} />
        <meshStandardMaterial color={selected ? "#667873" : "#7f8986"} metalness={0.48} roughness={0.46} />
      </mesh>
      {selectionGeometry && (
        <lineSegments geometry={selectionGeometry}>
          <lineBasicMaterial color="#167a5a" />
        </lineSegments>
      )}
      {debugGeometry && <lineSegments geometry={debugGeometry}><lineBasicMaterial color="#e8c979" transparent opacity={0.7} /></lineSegments>}
    </group>
  );

  if (!selected || !transformEnabled) return content;
  return (
    <>
      {content}
      <TransformControls
        object={group}
        mode={transformMode}
        size={1.05}
        translationSnap={translationSnapMm * scale}
        rotationSnap={THREE.MathUtils.degToRad(rotationSnapDeg)}
        onMouseDown={() => onDraggingChange(true)}
        onMouseUp={() => onDraggingChange(false)}
        onObjectChange={() => {
          const position = group.current?.position;
          const nextRotation = group.current?.rotation;
          if (position && nextRotation) onTransform(
            [position.x / scale, position.y / scale, position.z / scale],
            [
              THREE.MathUtils.radToDeg(nextRotation.x),
              THREE.MathUtils.radToDeg(nextRotation.y),
              THREE.MathUtils.radToDeg(nextRotation.z),
            ],
          );
        }}
      />
    </>
  );
}

function CadBodyModel({ body, selected, transformEnabled, onSelect, onTransform, onDraggingChange, transformMode, translationSnapMm, rotationSnapDeg }: {
  body: CadBody;
  selected: boolean;
  transformEnabled: boolean;
  onSelect: () => void;
  onTransform: (position: Vec3, rotation: Vec3) => void;
  onDraggingChange: (dragging: boolean) => void;
  transformMode: "translate" | "rotate";
  translationSnapMm: number;
  rotationSnapDeg: number;
}) {
  const group = useRef<THREE.Group>(null);
  const scale = 0.001;
  const rotation = sceneEulerRadians(body.rotation);
  const geometry = useMemo(() => {
    const next = new THREE.BufferGeometry();
    next.setAttribute("position", new THREE.Float32BufferAttribute(
      body.surfaceMesh.vertices.flatMap((vertex) => vertex.map((component) => component * scale)),
      3,
    ));
    next.setIndex(body.surfaceMesh.triangles.flat());
    next.computeVertexNormals();
    next.computeBoundingSphere();
    return next;
  }, [body.surfaceMesh]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const selectionGeometry = useMemo(() => selected ? new THREE.EdgesGeometry(geometry, 28) : null, [geometry, selected]);
  useEffect(() => () => selectionGeometry?.dispose(), [selectionGeometry]);
  const materialColor = cadBodyColor(body);
  const content = (
    <group
      ref={group}
      position={body.position.map((value) => value * scale) as Vec3}
      rotation={rotation}
      visible={body.visible && body.role !== "ignored"}
    >
      <mesh geometry={geometry} onClick={(event) => { event.stopPropagation(); onSelect(); }}>
        <meshStandardMaterial
          color={materialColor}
          metalness={body.role === "soft_magnetic" ? 0.5 : body.role === "nonmagnetic" ? 0.08 : 0.24}
          roughness={body.role === "permanent_magnet" ? 0.42 : 0.58}
          side={THREE.DoubleSide}
        />
      </mesh>
      {selectionGeometry && <lineSegments geometry={selectionGeometry} renderOrder={25}>
        <lineBasicMaterial color="#18a978" depthTest={false} />
      </lineSegments>}
    </group>
  );

  if (!selected || !transformEnabled || body.role === "ignored") return content;
  return <>
    {content}
    <TransformControls
      object={group}
      mode={transformMode}
      size={1.05}
      translationSnap={translationSnapMm * scale}
      rotationSnap={THREE.MathUtils.degToRad(rotationSnapDeg)}
      onMouseDown={() => onDraggingChange(true)}
      onMouseUp={() => onDraggingChange(false)}
      onObjectChange={() => {
        const position = group.current?.position;
        const nextRotation = group.current?.rotation;
        if (position && nextRotation) onTransform(
          [position.x / scale, position.y / scale, position.z / scale],
          [
            THREE.MathUtils.radToDeg(nextRotation.x),
            THREE.MathUtils.radToDeg(nextRotation.y),
            THREE.MathUtils.radToDeg(nextRotation.z),
          ],
        );
      }}
    />
  </>;
}

const SENSITIVE_AXIS_COLORS: Record<SensorSensitiveAxis, string> = {
  x: "#ff6257",
  y: "#25c873",
  z: "#4f86ff",
};

function SensitiveAxisGuide({ axis, origin, length }: {
  axis: SensorSensitiveAxis;
  origin: Vec3;
  length: number;
}) {
  const rotation: Vec3 = axis === "x"
    ? [0, 0, -Math.PI / 2]
    : axis === "z"
      ? [Math.PI / 2, 0, 0]
      : [0, 0, 0];
  const coneHeight = 0.00062;
  const shaftLength = Math.max(0.0004, length - coneHeight * 0.45);
  const color = SENSITIVE_AXIS_COLORS[axis];
  const ignoreRaycast = () => undefined;

  return (
    <group position={origin} rotation={rotation}>
      <mesh raycast={ignoreRaycast} renderOrder={40}>
        <cylinderGeometry args={[0.000055, 0.000055, shaftLength * 2, 10]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.95} />
      </mesh>
      <mesh raycast={ignoreRaycast} renderOrder={40} position={[0, length, 0]}>
        <coneGeometry args={[0.00027, coneHeight, 12]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.95} />
      </mesh>
      <mesh raycast={ignoreRaycast} renderOrder={40} position={[0, -length, 0]} rotation={[0, 0, Math.PI]}>
        <coneGeometry args={[0.00027, coneHeight, 12]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.95} />
      </mesh>
    </group>
  );
}

function SensorModel({ sensor, selected, transformEnabled, onSelect, onTransform, onDraggingChange, transformMode, translationSnapMm, rotationSnapDeg, showSensitiveAxes, theme }: {
  sensor: Sensor;
  selected: boolean;
  transformEnabled: boolean;
  onSelect: () => void;
  onTransform: (position: Vec3, rotation: Vec3) => void;
  onDraggingChange: (dragging: boolean) => void;
  transformMode: "translate" | "rotate";
  translationSnapMm: number;
  rotationSnapDeg: number;
  showSensitiveAxes: boolean;
  theme: FluxLabTheme;
}) {
  const group = useRef<THREE.Group>(null);
  const scale = 0.001;
  const rotation = sceneEulerRadians(sensor.rotation);
  const definition = resolveSensorDefinition(sensor.model, sensor.packageVariant);
  const body = definition.bodyMm.map((v) => v * scale) as Vec3;
  const sensingOffsets = (definition.sensingOffsetsMm ?? [definition.sensingOffsetMm])
    .map((offset) => offset.map((v) => v * scale) as Vec3);
  const sensitiveAxes = getSensorSensitiveAxes(sensor.model);
  const sensitiveAxisLength = Math.max(0.0036, Math.max(...body) * 0.78);
  const leadAxisIndex = definition.leadAxis === "x" ? 0 : 1;
  const rowAxisIndex = leadAxisIndex === 0 ? 1 : 0;
  const leadLength = Math.max(0.0002, (definition.leadSpanMm * scale - body[leadAxisIndex]) / 2);
  const leadSize: Vec3 = definition.leadAxis === "x" ? [leadLength, 0.00024, 0.00012] : [0.00024, leadLength, 0.00012];
  const content = (
    <group ref={group} position={sensor.position.map((v) => v * scale) as Vec3} rotation={rotation}>
      <mesh onClick={(event) => { event.stopPropagation(); onSelect(); }}>
        <boxGeometry args={body} />
        <meshStandardMaterial color={selected ? "#167a5a" : theme === "dark" ? "#4b5c55" : "#212d29"} roughness={0.65} />
      </mesh>
      {definition.leadLayout === "single-row"
        ? Array.from({ length: definition.pinRows[0] }, (_, index) => {
          const visibleLength = (definition.renderedLeadLengthMm ?? 4) * scale;
          const pitch = (definition.leadPitchMm ?? 1.27) * scale;
          const position: Vec3 = [
            (index - (definition.pinRows[0] - 1) / 2) * pitch,
            -body[1] / 2 - visibleLength / 2,
            -body[2] * .2,
          ];
          const contactSize: Vec3 = [0.0004, visibleLength, 0.0004];
          return <mesh key={`single-${index}`} position={position}><boxGeometry args={contactSize} /><meshStandardMaterial color="#b8b9b6" metalness={.55} roughness={.35} /></mesh>;
        })
        : [-1, 1].flatMap((side, sideIndex) => Array.from({ length: definition.pinRows[sideIndex] }, (_, index) => {
          const pinCount = definition.pinRows[sideIndex];
          const alongRow = pinCount === 1 ? 0 : (index / (pinCount - 1) - .5) * body[rowAxisIndex] * .72;
          const noLeadOffset = definition.packageStyle === "no-lead" ? leadLength / 2 : 0;
          const contactCenter = side * (body[leadAxisIndex] / 2 + leadLength / 2 - noLeadOffset);
          const position: Vec3 = definition.leadAxis === "x" ? [contactCenter, alongRow, -body[2] * .48] : [alongRow, contactCenter, -body[2] * .48];
          const contactSize = definition.packageStyle === "no-lead"
            ? (definition.leadAxis === "x" ? [0.00034, 0.00028, 0.00005] : [0.00028, 0.00034, 0.00005] as Vec3)
            : leadSize;
          return <mesh key={`${side}-${index}`} position={position}><boxGeometry args={contactSize} /><meshStandardMaterial color="#b8b9b6" metalness={.55} roughness={.35} /></mesh>;
        }))}
      <mesh position={[body[0] * .34, body[1] * .34, body[2] * .51]}>
        <sphereGeometry args={[0.00016, 16, 8]} />
        <meshStandardMaterial color="#f4eee0" />
      </mesh>
      {sensingOffsets.map((sensingOffset, index) => <mesh key={index} position={sensingOffset}>
          <sphereGeometry args={[0.00018, 16, 8]} />
          <meshBasicMaterial color="#f0b447" depthTest={false} />
        </mesh>)}
      {showSensitiveAxes && sensingOffsets.flatMap((sensingOffset, siteIndex) => sensitiveAxes.map((axis) => (
        <SensitiveAxisGuide key={`${siteIndex}-${axis}`} axis={axis} origin={sensingOffset} length={sensitiveAxisLength} />
      )))}
    </group>
  );

  if (!selected || !transformEnabled) return content;
  return (
    <>
      {content}
      <TransformControls
        object={group}
        mode={transformMode}
        size={1.05}
        translationSnap={translationSnapMm * scale}
        rotationSnap={THREE.MathUtils.degToRad(rotationSnapDeg)}
        onMouseDown={() => onDraggingChange(true)}
        onMouseUp={() => onDraggingChange(false)}
        onObjectChange={() => {
          const position = group.current?.position;
          const nextRotation = group.current?.rotation;
          if (position && nextRotation) onTransform(
            [position.x / scale, position.y / scale, position.z / scale],
            [
              THREE.MathUtils.radToDeg(nextRotation.x),
              THREE.MathUtils.radToDeg(nextRotation.y),
              THREE.MathUtils.radToDeg(nextRotation.z),
            ],
          );
        }}
      />
    </>
  );
}

function FieldArrowBatch({ points, vectors, max }: { points: Vec3[]; vectors: Vec3[]; max: number }) {
  const cones = useRef<THREE.InstancedMesh>(null);
  const transforms = useMemo(
    () => points.map((point, index) => fieldArrowTransform(point, vectors[index] ?? [0, 0, 0], max)),
    [points, vectors, max],
  );
  const shaftGeometry = useMemo(() => {
    const positions: number[] = [];
    transforms.forEach(({ origin, direction, shaftLength }) => {
      positions.push(...origin);
      positions.push(
        origin[0] + direction[0] * shaftLength,
        origin[1] + direction[1] * shaftLength,
        origin[2] + direction[2] * shaftLength,
      );
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return geometry;
  }, [transforms]);
  useEffect(() => () => shaftGeometry.dispose(), [shaftGeometry]);
  useLayoutEffect(() => {
    const mesh = cones.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    transforms.forEach(({ origin, direction, length, headLength, headWidth }, index) => {
      const directionVector = new THREE.Vector3(...direction);
      quaternion.setFromUnitVectors(up, directionVector);
      matrix.compose(
        new THREE.Vector3(...origin).addScaledVector(directionVector, length - headLength / 2),
        quaternion,
        new THREE.Vector3(headWidth, headLength, headWidth),
      );
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [transforms]);
  if (!transforms.length) return null;
  return <>
    <lineSegments geometry={shaftGeometry}><lineBasicMaterial color={0x167a5a} /></lineSegments>
    <instancedMesh ref={cones} args={[undefined, undefined, transforms.length]}>
      <coneGeometry args={[1, 1, 8]} />
      <meshBasicMaterial color={0x167a5a} />
    </instancedMesh>
  </>;
}

function ViewportDiagnostics() {
  const gl = useThree((state) => state.gl);
  const enabled = useRef(false);
  const snapshot = useCallback(() => ({
    memory: { ...gl.info.memory },
    render: { ...gl.info.render },
    programs: gl.info.programs?.length ?? 0,
  }), [gl]);
  useFrame(() => {
    if (enabled.current) document.querySelector("canvas")?.setAttribute("data-fluxlab-viewport-diagnostics", JSON.stringify(snapshot()));
  });
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("fluxlabPerf") !== "1") return;
    enabled.current = true;
    window.__fluxlabViewportDiagnostics = snapshot;
    document.querySelector("canvas")?.setAttribute("data-fluxlab-viewport-diagnostics", JSON.stringify(snapshot()));
    return () => {
      enabled.current = false;
      delete window.__fluxlabViewportDiagnostics;
      document.querySelector("canvas")?.removeAttribute("data-fluxlab-viewport-diagnostics");
    };
  }, [snapshot]);
  return null;
}

const MagneticScene = memo(function MagneticScene({ magnets, softBodies, cadBodies, sensors, simulation, selectedId, onSelect, onMagnetMove, onMagnetRotate, onSoftBodyMove, onSoftBodyRotate, onCadBodyMove, onCadBodyRotate, onSensorMove, onSensorRotate, onDraggingChange, transformMode, transformLocked, translationSnapMm, rotationSnapDeg, showArrows, showLines, fieldLinesStale, showMeshDebug, showSensitiveAxes, theme }: {
  magnets: Magnet[];
  softBodies: SoftMagneticBody[];
  cadBodies: CadBody[];
  sensors: Sensor[];
  simulation: Simulation | null;
  selectedId: string;
  onSelect: (id: string) => void;
  onMagnetMove: (id: string, position: Vec3) => void;
  onMagnetRotate: (id: string, rotation: Vec3) => void;
  onSoftBodyMove: (id: string, position: Vec3) => void;
  onSoftBodyRotate: (id: string, rotation: Vec3) => void;
  onCadBodyMove: (id: string, position: Vec3) => void;
  onCadBodyRotate: (id: string, rotation: Vec3) => void;
  onSensorMove: (id: string, position: Vec3) => void;
  onSensorRotate: (id: string, rotation: Vec3) => void;
  onDraggingChange: (dragging: boolean) => void;
  transformMode: "translate" | "rotate";
  transformLocked: boolean;
  translationSnapMm: number;
  rotationSnapDeg: number;
  showArrows: boolean;
  showLines: boolean;
  fieldLinesStale: boolean;
  showMeshDebug: boolean;
  showSensitiveAxes: boolean;
  theme: FluxLabTheme;
}) {
  const max = simulation?.plane.magnitudes.reduce((a, b) => Math.max(a, b), 0) ?? 1;
  const dark = theme === "dark";
  return (
    <Canvas
      frameloop="demand"
      camera={{ position: [0.024, 0.021, 0.025], fov: 43, near: 0.0001, far: 10 }}
      onPointerMissed={() => onSelect("")}
    >
      <ViewportDiagnostics />
      <color attach="background" args={[dark ? "#0d1310" : "#e9e9e3"]} />
      <ambientLight intensity={dark ? 1.25 : 1.5} />
      <directionalLight position={[.02,.03,.04]} intensity={2.2} />
      <Grid args={[.04, .04]} cellSize={.001} sectionSize={.005} cellColor={dark ? "#26332d" : "#c7cbc5"} sectionColor={dark ? "#4b6057" : "#9ca69f"} fadeDistance={.065} infiniteGrid />
      <axesHelper args={[.014]} />
      {magnets.map((magnet) => (
        <PoleMagnet key={magnet.id} magnet={magnet} selected={selectedId === magnet.id} transformEnabled={!transformLocked} onSelect={() => onSelect(magnet.id)} onTransform={(position, rotation) => { onMagnetMove(magnet.id, position); if (transformMode === "rotate") onMagnetRotate(magnet.id, rotation); }} onDraggingChange={onDraggingChange} transformMode={transformMode} translationSnapMm={translationSnapMm} rotationSnapDeg={rotationSnapDeg} />
      ))}
      {softBodies.map((body) => (
        <SoftPlateModel key={body.id} body={body} selected={selectedId === body.id} transformEnabled={!transformLocked} meshDivisions={simulation?.soft_material_results.find((result) => result.id === body.id)?.mesh_divisions} showMeshDebug={showMeshDebug} onSelect={() => onSelect(body.id)} onTransform={(position, rotation) => { onSoftBodyMove(body.id, position); if (transformMode === "rotate") onSoftBodyRotate(body.id, rotation); }} onDraggingChange={onDraggingChange} transformMode={transformMode} translationSnapMm={translationSnapMm} rotationSnapDeg={rotationSnapDeg} />
      ))}
      {cadBodies.map((body) => (
        <CadBodyModel key={body.id} body={body} selected={selectedId === body.id} transformEnabled={!transformLocked} onSelect={() => onSelect(body.id)} onTransform={(position, rotation) => { onCadBodyMove(body.id, position); if (transformMode === "rotate") onCadBodyRotate(body.id, rotation); }} onDraggingChange={onDraggingChange} transformMode={transformMode} translationSnapMm={translationSnapMm} rotationSnapDeg={rotationSnapDeg} />
      ))}
      {sensors.map((sensor) => <SensorModel key={sensor.id} sensor={sensor} selected={selectedId === sensor.id} transformEnabled={!transformLocked} onSelect={() => onSelect(sensor.id)} onTransform={(position, rotation) => { onSensorMove(sensor.id, position); if (transformMode === "rotate") onSensorRotate(sensor.id, rotation); }} onDraggingChange={onDraggingChange} transformMode={transformMode} translationSnapMm={translationSnapMm} rotationSnapDeg={rotationSnapDeg} showSensitiveAxes={showSensitiveAxes} theme={theme} />)}
      {showArrows && simulation && <FieldArrowBatch points={simulation.plane.points} vectors={simulation.plane.vectors} max={max} />}
      {showLines && simulation?.lines.map((points, i) => points.length > 1 && (
        <Line key={i} points={points.map((p) => p.map((v) => v / 1000) as Vec3)} color="#d89533" lineWidth={1.25} transparent opacity={fieldLinesStale ? 0.28 : 0.78} />
      ))}
      <OrbitControls makeDefault enableDamping dampingFactor={0.08} />
    </Canvas>
  );
});

function TripleInput({ label, value, unit, disabled = false, onChange }: { label: string; value: Vec3; unit: string; disabled?: boolean; onChange: (next: Vec3) => void }) {
  return (
    <>
      <div className="section-title" style={{ marginBottom: 7 }}>{label}</div>
      <div className="field-row">
        {(["X", "Y", "Z"] as const).map((axis, index) => (
          <div className="field" key={axis}>
            <label>{axis}</label>
            <div className="field-unit">
              <EditableNumberInput
                ariaLabel={`${label} ${axis}`}
                disabled={disabled}
                step={unit === "°" ? 5 : .5}
                value={value[index]}
                onCommit={(nextValue) => {
                  const next = [...value] as Vec3;
                  next[index] = nextValue;
                  onChange(next);
                }}
              />
              <span>{unit}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function EditableNumberInput({
  ariaLabel,
  disabled = false,
  max,
  min,
  normalize = (next) => next,
  precision = 2,
  step,
  value,
  onCommit,
}: {
  ariaLabel: string;
  disabled?: boolean;
  max?: number;
  min?: number;
  normalize?: (next: number) => number;
  precision?: number;
  step: number;
  value: number;
  onCommit: (next: number) => void;
}) {
  const formattedValue = round(value, precision);
  const input = useRef<HTMLInputElement>(null);
  const editing = useRef(false);
  const commitTimer = useRef<number | null>(null);
  const cancelOnBlur = useRef(false);

  const clearCommitTimer = () => {
    if (commitTimer.current !== null) {
      window.clearTimeout(commitTimer.current);
      commitTimer.current = null;
    }
  };

  const parseDraft = (text: string) => {
    if (text.trim() === "") return null;
    const next = Number(text);
    return Number.isFinite(next) ? next : null;
  };

  const commitDraft = (text: string) => {
    clearCommitTimer();
    const parsed = parseDraft(text);
    if (parsed === null) return null;
    const next = normalize(parsed);
    if (next !== value) onCommit(next);
    return next;
  };

  useEffect(() => {
    if (!editing.current && input.current) input.current.value = formattedValue;
  }, [formattedValue]);

  useEffect(() => () => {
    if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
  }, []);

  return (
    <input
      aria-label={ariaLabel}
      disabled={disabled}
      max={max}
      min={min}
      ref={input}
      type="number"
      step={step}
      defaultValue={formattedValue}
      onFocus={() => { editing.current = true; }}
      onChange={(event) => {
        const nextDraft = event.target.value;
        clearCommitTimer();
        const parsed = parseDraft(nextDraft);
        if (parsed !== null) {
          commitTimer.current = window.setTimeout(() => {
            commitTimer.current = null;
            const next = normalize(parsed);
            onCommit(next);
          }, 240);
        }
      }}
      onBlur={(event) => {
        editing.current = false;
        if (cancelOnBlur.current) {
          cancelOnBlur.current = false;
          clearCommitTimer();
          event.currentTarget.value = formattedValue;
        } else {
          const next = commitDraft(event.currentTarget.value);
          if (next !== null) event.currentTarget.value = round(next, precision);
          else event.currentTarget.value = formattedValue;
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          cancelOnBlur.current = true;
          clearCommitTimer();
          event.currentTarget.value = formattedValue;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function HallTransferChart({ result }: { result: ReturnType<typeof calculateTmag5170> }) {
  const colors = ["#db5f52", "#167a5a", "#3f69c5"];
  const labels = ["X", "Y", "Z"];
  const markerX = (field: number, range: number) => 18 + Math.max(0, Math.min(1, (field + range) / (2 * range))) * 284;
  const markerY = (code: number) => 96 - (code + 2048) / 4095 * 76;
  return (
    <div className="sensor-chart">
      <div className="chart-title"><span>Per-axis signed transfer</span><span>{result.rangesMt.map((range, index) => `${labels[index]} ±${range}`).join(" · ")} mT</span></div>
      <svg viewBox="0 0 320 112" role="img" aria-label="TMAG5170 signed field to 12-bit result transfer graph">
        <line x1="18" y1="58" x2="302" y2="58" className="chart-grid" />
        <line x1="160" y1="16" x2="160" y2="100" className="chart-grid" />
        <path d="M 18 96 L 302 20" className="chart-line" />
        {result.axes.map((axis, index) => (
          <g key={labels[index]}>
            <line x1={markerX(axis.fieldMt, axis.rangeMt)} y1="100" x2={markerX(axis.fieldMt, axis.rangeMt)} y2={markerY(axis.code12)} stroke={colors[index]} strokeDasharray="2 3" opacity=".5" />
            <circle cx={markerX(axis.fieldMt, axis.rangeMt)} cy={markerY(axis.code12)} r="4" fill={colors[index]} />
            <text x={markerX(axis.fieldMt, axis.rangeMt) + 6} y={markerY(axis.code12) - 5} fill={colors[index]}>{labels[index]}</text>
          </g>
        ))}
        <text x="18" y="109">−FS</text><text x="151" y="109">0</text><text x="287" y="109">+FS</text>
      </svg>
    </div>
  );
}

function AnalogHallTransferChart({ result, name }: {
  result: ReturnType<typeof calculateTmag5253>;
  name: string;
}) {
  const markerX = 18 + Math.max(0, Math.min(1, (result.fieldMt + result.rangeMt) / (2 * result.rangeMt))) * 284;
  const markerY = 96 - Math.max(0, Math.min(1, result.outputV / result.supplyV)) * 76;
  return (
    <div className="sensor-chart">
      <div className="chart-title"><span>Ratiometric Z transfer</span><span>{round(result.sensitivityMvPerMt, 1)} mV/mT</span></div>
      <svg viewBox="0 0 320 112" role="img" aria-label={`${name} Z-axis field to analog voltage transfer graph`}>
        <line x1="18" y1="58" x2="302" y2="58" className="chart-grid" />
        <line x1="160" y1="16" x2="160" y2="100" className="chart-grid" />
        <path d="M 18 96 L 302 20" className="chart-line" />
        <line x1={markerX} y1="100" x2={markerX} y2={markerY} stroke="#3f69c5" strokeDasharray="2 3" opacity=".55" />
        <circle cx={markerX} cy={markerY} r="4" fill={result.saturated ? "#db5f52" : "#3f69c5"} />
        <text x={markerX + 6} y={markerY - 5} fill={result.saturated ? "#db5f52" : "#3f69c5"}>{round(result.outputV, 2)} V</text>
        <text x="18" y="109">−FS</text><text x="151" y="109">0</text><text x="287" y="109">+FS</text>
      </svg>
    </div>
  );
}

function HallSwitchChart({ result }: { result: ReturnType<typeof calculateTmag5231> }) {
  const maxMt = 3;
  const scaleX = (field: number) => 18 + Math.min(maxMt, field) / maxMt * 284;
  return (
    <div className="sensor-chart">
      <div className="chart-title"><span>Omnipolar hysteresis</span><span>|Bz|</span></div>
      <svg viewBox="0 0 320 112" role="img" aria-label="TMAG5231 Hall switch operate and release threshold graph">
        <line x1="18" y1="58" x2="302" y2="58" className="chart-grid" />
        <line x1={scaleX(result.releaseMt)} y1="20" x2={scaleX(result.releaseMt)} y2="96" stroke="#d89533" strokeDasharray="3 3" />
        <line x1={scaleX(result.operateMt)} y1="20" x2={scaleX(result.operateMt)} y2="96" stroke="#db5f52" strokeDasharray="3 3" />
        <path d={`M 18 28 L ${scaleX(result.operateMt)} 28 L ${scaleX(result.operateMt)} 88 L 302 88`} className="chart-line" />
        <circle cx={scaleX(result.magnitudeMt)} cy={result.active ? 88 : 28} r="5" fill={result.active ? "#167a5a" : "#3f69c5"} />
        <text x={scaleX(result.releaseMt) - 12} y="108">BRP</text><text x={scaleX(result.operateMt) - 12} y="108">BOP</text>
      </svg>
    </div>
  );
}

function DualHallSwitchChart({ result, name }: {
  result: ReturnType<typeof calculateTmag5133>;
  name: string;
}) {
  const maxMt = result.operateMt * 1.6;
  const scaleX = (field: number) => 18 + (Math.max(-maxMt, Math.min(maxMt, field)) + maxMt) / (2 * maxMt) * 284;
  const markerColor = result.positive.active || result.negative.active ? "#167a5a" : "#3f69c5";
  return (
    <div className="sensor-chart">
      <div className="chart-title"><span>Dual-unipolar X hysteresis</span><span>−Bx / +Bx</span></div>
      <svg viewBox="0 0 320 112" role="img" aria-label={`${name} X-axis dual-unipolar Hall switch threshold graph`}>
        <rect x="18" y="22" width={scaleX(-result.operateMt) - 18} height="66" fill="var(--chart-zone-negative)" />
        <rect x={scaleX(result.operateMt)} y="22" width={302 - scaleX(result.operateMt)} height="66" fill="var(--chart-zone-positive)" />
        <line x1="18" y1="58" x2="302" y2="58" className="chart-grid" />
        <line x1="160" y1="18" x2="160" y2="96" className="chart-grid" />
        {[-result.operateMt, -result.releaseMt, result.releaseMt, result.operateMt].map((threshold, index) => (
          <line key={threshold} x1={scaleX(threshold)} y1="20" x2={scaleX(threshold)} y2="96" stroke={index === 0 || index === 3 ? "#db5f52" : "#d89533"} strokeDasharray="3 3" />
        ))}
        <circle cx={scaleX(result.fieldMt)} cy="58" r="5" fill={markerColor} />
        <text x="18" y="108">−Bx active</text><text x="148" y="108">0</text><text x="257" y="108">+Bx active</text>
      </svg>
    </div>
  );
}

function ZAxisTmrTransferChart({ result, name }: {
  result: ReturnType<typeof calculateTmr2584>;
  name: string;
}) {
  const limit = result.outputLimitMt;
  const maxOutput = Math.max(1e-9, Math.abs(limit * result.sensitivityMvPerVPerMt));
  const x = (field: number) => 18 + (Math.max(-limit, Math.min(limit, field)) + limit) / (2 * limit) * 284;
  const y = (output: number) => 58 - Math.max(-1, Math.min(1, output / maxOutput)) * 38;
  const lineStart = -limit * result.sensitivityMvPerVPerMt;
  const lineEnd = limit * result.sensitivityMvPerVPerMt;
  const markerColor = result.fieldState === "linear" ? "#3f69c5" : result.fieldState === "outside-linear" ? "#d89533" : "#db5f52";
  return (
    <div className="sensor-chart">
      <div className="chart-title"><span>Normalized Z bridge transfer</span><span>{round(result.sensitivityMvPerVPerMt, 2)} mV/V/mT</span></div>
      <svg viewBox="0 0 320 112" role="img" aria-label={`${name} Z-axis field to differential TMR bridge output graph`}>
        <line x1="18" y1="58" x2="302" y2="58" className="chart-grid" />
        <line x1="160" y1="16" x2="160" y2="100" className="chart-grid" />
        {result.linearRangeMt < limit && <>
          <line x1={x(-result.linearRangeMt)} y1="18" x2={x(-result.linearRangeMt)} y2="98" stroke="#d89533" strokeDasharray="3 3" />
          <line x1={x(result.linearRangeMt)} y1="18" x2={x(result.linearRangeMt)} y2="98" stroke="#d89533" strokeDasharray="3 3" />
        </>}
        <path d={`M 18 ${y(lineStart)} L 302 ${y(lineEnd)}`} className="chart-line" />
        <line x1={x(result.fieldMt)} y1="100" x2={x(result.fieldMt)} y2={y(result.normalizedOutputMvPerV)} stroke={markerColor} strokeDasharray="2 3" opacity=".55" />
        <circle cx={x(result.fieldMt)} cy={y(result.normalizedOutputMvPerV)} r="5" fill={markerColor} />
        <text x="18" y="109">−{limit} mT</text><text x="151" y="109">0</text><text x="267" y="109">+{limit}</text>
      </svg>
    </div>
  );
}

function TmrWaveformChart({ result, name }: {
  result: { angleDeg: number; sinBridge: number; cosBridge: number };
  name: string;
}) {
  const points = Array.from({ length: 73 }, (_, index) => index * 5);
  const path = (kind: "sin" | "cos") => points.map((angle, index) => {
    const value = kind === "sin" ? Math.sin(angle * Math.PI / 180) : Math.cos(angle * Math.PI / 180);
    return `${index === 0 ? "M" : "L"} ${18 + angle / 360 * 284} ${58 - value * 36}`;
  }).join(" ");
  const markerX = 18 + result.angleDeg / 360 * 284;
  return (
    <div className="sensor-chart">
      <div className="chart-title"><span>Ideal internal TMR bridges</span><span>cos X · sin Y</span></div>
      <svg viewBox="0 0 320 112" role="img" aria-label={`${name} ideal sine and cosine bridge waveforms`}>
        <line x1="18" y1="58" x2="302" y2="58" className="chart-grid" />
        <line x1={markerX} y1="16" x2={markerX} y2="98" stroke="#d89533" strokeDasharray="3 3" />
        <path d={path("cos")} className="chart-line chart-x" />
        <path d={path("sin")} className="chart-line chart-y" />
        <circle cx={markerX} cy={58 - result.cosBridge * 36} r="4" fill="#db5f52" />
        <circle cx={markerX} cy={58 - result.sinBridge * 36} r="4" fill="#167a5a" />
        <text x="18" y="109">0°</text><text x="151" y="109">180°</text><text x="280" y="109">360°</text>
      </svg>
    </div>
  );
}

function BenchComparisonPlot({ comparisons }: { comparisons: BenchComparison[] }) {
  const values = comparisons.flatMap((comparison) => [comparison.measuredMeanMt, comparison.simulatedMt]);
  const extent = Math.max(1, ...values.map(Math.abs)) * 1.12;
  const projectX = (value: number) => 18 + (value + extent) / (2 * extent) * 100;
  const projectY = (value: number) => 118 - (value + extent) / (2 * extent) * 100;
  return (
    <div className="sensor-chart bench-chart">
      <div className="chart-title"><span>Measured vs simulated</span><span>mT</span></div>
      <svg viewBox="0 0 136 136" role="img" aria-label="Measured versus simulated magnetic field plot">
        <line x1="18" y1="118" x2="118" y2="18" className="bench-equality" />
        <line x1="18" y1="118" x2="122" y2="118" className="chart-axis" />
        <line x1="18" y1="118" x2="18" y2="14" className="chart-axis" />
        {comparisons.map((comparison) => (
          <g key={comparison.caseId}>
            <line x1={projectX(comparison.measuredMeanMt)} y1={projectY(comparison.measuredMeanMt)} x2={projectX(comparison.measuredMeanMt)} y2={projectY(comparison.simulatedMt)} className="bench-error-line" />
            <circle cx={projectX(comparison.measuredMeanMt)} cy={projectY(comparison.simulatedMt)} r="3.5" className={comparison.passes ? "bench-point pass" : "bench-point fail"}>
              <title>{comparison.caseId}: measured {round(comparison.measuredMeanMt)} mT, simulated {round(comparison.simulatedMt)} mT</title>
            </circle>
          </g>
        ))}
        <text x="75" y="133">Measured</text><text x="2" y="13">Sim.</text>
      </svg>
    </div>
  );
}

const CAD_MAGNETIZATION_AXES: Array<{ label: string; value: Vec3 }> = [
  { label: "+X", value: [1, 0, 0] },
  { label: "−X", value: [-1, 0, 0] },
  { label: "+Y", value: [0, 1, 0] },
  { label: "−Y", value: [0, -1, 0] },
  { label: "+Z", value: [0, 0, 1] },
  { label: "−Z", value: [0, 0, -1] },
];

const cadAxisKey = (axis: Vec3) => CAD_MAGNETIZATION_AXES.findIndex(({ value }) => (
  value.every((component, index) => component === axis[index])
));

function CadBodyMaterialFields({ body, onChange, nonlinearCpu = false }: { body: CadBody; onChange: (body: CadBody) => void; nonlinearCpu?: boolean }) {
  const structuralMaterial = CAD_STRUCTURAL_MATERIALS.find((material) => material.id === body.structuralMaterialId)
    ?? CAD_STRUCTURAL_MATERIALS[0];
  const magnetMaterial = getMaterial(body.magnet.materialId);
  const magnetGrade = getGrade(body.magnet.materialId, body.magnet.gradeId);
  const softMaterial = getSoftMaterial(body.softMaterial.materialId);
  const axisIndex = cadAxisKey(body.magnet.magnetizationDirection);

  return <>
    <div className="field">
      <label>Simulation role</label>
      <select
        aria-label={`${body.name} simulation role`}
        value={body.role}
        onChange={(event) => {
          const role = event.target.value as CadBodyRole;
          onChange({ ...body, role, visible: role === "ignored" ? false : true });
        }}
      >
        <option value="nonmagnetic">Structural / nonmagnetic</option>
        <option value="permanent_magnet">Permanent magnet</option>
        <option value="soft_magnetic">Soft magnetic material</option>
        <option value="ignored">Ignore body</option>
      </select>
    </div>

    {body.role === "nonmagnetic" && <>
      <div className="field" style={{ marginTop: 9 }}>
        <label>Structural material</label>
        <select
          aria-label={`${body.name} structural material`}
          value={structuralMaterial.id}
          onChange={(event) => onChange(applyCadStructuralMaterial(body, event.target.value))}
        >
          {CAD_STRUCTURAL_MATERIALS.map((material) => <option key={material.id} value={material.id}>{material.name}</option>)}
        </select>
      </div>
      <p className="hint">{structuralMaterial.description}</p>
    </>}

    {body.role === "permanent_magnet" && <>
      <div className="field" style={{ marginTop: 9 }}>
        <label>Magnet material</label>
        <select
          aria-label={`${body.name} magnet material`}
          value={body.magnet.materialId}
          onChange={(event) => onChange(applyCadMagnetMaterial(body, { materialId: event.target.value as MagnetMaterialId }))}
        >
          {MAGNET_MATERIALS.map((material) => <option key={material.id} value={material.id}>{material.label}</option>)}
        </select>
      </div>
      {magnetMaterial && magnetGrade && <>
        <div className="field-row material-fields">
          <div className="field" style={{ gridColumn: "span 2" }}>
            <label>Grade</label>
            <select
              aria-label={`${body.name} magnet grade`}
              value={body.magnet.gradeId}
              onChange={(event) => onChange(applyCadMagnetMaterial(body, { gradeId: event.target.value }))}
            >
              {magnetMaterial.grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Remanence</label>
            <select
              aria-label={`${body.name} remanence band`}
              value={body.magnet.remanenceBand}
              onChange={(event) => onChange(applyCadMagnetMaterial(body, { remanenceBand: event.target.value as RemanenceBand }))}
            >
              <option value="low">Low</option><option value="average">Average</option><option value="high">High</option>
            </select>
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label>Temperature</label>
            <div className="field-unit"><input
              aria-label={`${body.name} magnet temperature`}
              type="number"
              step="5"
              value={body.magnet.temperatureC}
              onChange={(event) => onChange(applyCadMagnetMaterial(body, { temperatureC: Number(event.target.value) }))}
            /><span>°C</span></div>
          </div>
          <div className="field" style={{ gridColumn: "span 2" }}>
            <label>Local magnetization axis</label>
            <select
              aria-label={`${body.name} magnetization axis`}
              value={axisIndex < 0 ? 4 : axisIndex}
              onChange={(event) => onChange({
                ...body,
                magnet: { ...body.magnet, magnetizationDirection: [...CAD_MAGNETIZATION_AXES[Number(event.target.value)].value] as Vec3 },
              })}
            >
              {CAD_MAGNETIZATION_AXES.map((axis, index) => <option key={axis.label} value={index}>{axis.label}</option>)}
            </select>
          </div>
        </div>
        <div className="field" style={{ marginTop: 9 }}>
          <label>Polarity</label>
          <select
            aria-label={`${body.name} polarity`}
            value={body.magnet.polarity}
            onChange={(event) => onChange({ ...body, magnet: { ...body.magnet, polarity: Number(event.target.value) as 1 | -1 } })}
          >
            <option value="1">Along selected axis</option><option value="-1">Opposite selected axis</option>
          </select>
        </div>
        <div className="material-summary cad-material-summary">
          <div className="material-remanence"><span>Simulated remanence</span><strong>{round(body.magnet.remanence, 3)} mT</strong><small>at {round(body.magnet.temperatureC, 1)} °C</small></div>
          <p className="hint">Magnetization is uniform through the imported closed body. The selected axis is local to the CAD body and follows its rotation.</p>
        </div>
      </>}
    </>}

    {body.role === "soft_magnetic" && <>
      <div className="field" style={{ marginTop: 9 }}>
        <label>Soft magnetic material</label>
        <select
          aria-label={`${body.name} soft magnetic material`}
          value={body.softMaterial.materialId}
          onChange={(event) => onChange(applyCadSoftMaterial(body, event.target.value))}
        >
          {SOFT_MAGNETIC_MATERIALS.map((material) => <option key={material.id} value={material.id}>{material.name}</option>)}
        </select>
      </div>
      <div className="material-summary cad-material-summary">
        <div className="mechanical-grid">
          <span>Linear relative μr</span><b>{round(body.softMaterial.relativePermeability, 0)}</b>
          <span>Saturation reference</span><b>{round(body.softMaterial.saturationReferenceT, 3)} T</b>
          <span>Preview cells</span><b>{body.diagnostics.previewCellCount}</b>
          <span>Refined cells</span><b>{body.diagnostics.refinedCellCount}</b>
        </div>
        <p className="hint">{nonlinearCpu && body.softMaterial.materialId === "aisi-1008-linear-screening"
          ? "CPU mode solves the generic Modelica AISI 1008 nonlinear B–H approximation. The saved linear μr and engineering guard remain for compatibility, but μr is not frozen in this solve. Material data coverage, mesh convergence and bench validation are separate checks; this is not supplier-characterized steel."
          : softMaterial?.limitations ?? body.softMaterial.notes}</p>
        {body.softMaterial.sourceUrl && <a className="datasheet-link" href={body.softMaterial.sourceUrl} target="_blank" rel="noreferrer">Open material source ↗</a>}
      </div>
    </>}

    {body.role === "ignored" && <p className="hint">This body remains in the imported assembly record but is hidden from the viewport and excluded from all field calculations.</p>}
  </>;
}

export default function Simulator() {
  const [projectId, setProjectId] = useState(createProjectId);
  const [projectName, setProjectName] = useState(DEFAULT_PROJECT_NAME);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [newProjectDialogOpen, setNewProjectDialogOpen] = useState(false);
  const [openProjectDialogOpen, setOpenProjectDialogOpen] = useState(false);
  const [openProjectError, setOpenProjectError] = useState("");
  const [addObjectMenuOpen, setAddObjectMenuOpen] = useState(false);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveNameDraft, setSaveNameDraft] = useState(DEFAULT_PROJECT_NAME);
  const [saveProjectBusy, setSaveProjectBusy] = useState(false);
  const [saveProjectError, setSaveProjectError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<FluxLabTheme>("light");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [keybinds, setKeybinds] = useState<KeybindSettings>(cloneDefaultKeybinds);
  const [recordingKeybind, setRecordingKeybind] = useState<ShortcutAction | null>(null);
  const [keybindError, setKeybindError] = useState("");
  const [shortcutStatus, setShortcutStatus] = useState("");
  const [projectLibraryStatus, setProjectLibraryStatus] = useState<ProjectLibraryStatus>(DISCONNECTED_PROJECT_LIBRARY);
  const [projectLibraryBusy, setProjectLibraryBusy] = useState(false);
  const [projectLibraryError, setProjectLibraryError] = useState("");
  const [projectLibraryMessage, setProjectLibraryMessage] = useState("");
  const [repositoryDraft, setRepositoryDraft] = useState("");
  const [createRepositoryIfMissing, setCreateRepositoryIfMissing] = useState(true);
  const [projectVersions, setProjectVersions] = useState<ProjectVersion[]>([]);
  const [loadedProjectVersionCommit, setLoadedProjectVersionCommit] = useState<string | null>(null);
  const [libraryProjects, setLibraryProjects] = useState<LibraryProject[]>([]);
  const [magnets, setMagnets] = useState<Magnet[]>(initialMagnets);
  const [softBodies, setSoftBodies] = useState<SoftMagneticBody[]>([]);
  const [cadAssemblies, setCadAssemblies] = useState<CadAssembly[]>([]);
  const [cadImportDraft, setCadImportDraft] = useState<CadAssembly | null>(null);
  const [cadImportBusy, setCadImportBusy] = useState(false);
  const [cadImportError, setCadImportError] = useState("");
  const [sensors, setSensors] = useState<Sensor[]>(initialSensors);
  const [selectedId, setSelectedId] = useState("magnet-1");
  const [plane, setPlane] = useState<"xy" | "xz" | "yz">("xy");
  const [planeOffset, setPlaneOffset] = useState(0);
  const [showLines, setShowLines] = useState(true);
  const [showArrows, setShowArrows] = useState(true);
  const [showMeshDebug, setShowMeshDebug] = useState(false);
  const [showSensitiveAxes, setShowSensitiveAxes] = useState(false);
  const [liveFieldLinesWhileDragging, setLiveFieldLinesWhileDragging] = useState(DEFAULT_PERFORMANCE_SETTINGS.liveFieldLinesWhileDragging);
  const [transformDragging, setTransformDragging] = useState(false);
  const [fieldLinesStale, setFieldLinesStale] = useState(false);
  const [transformMode, setTransformMode] = useState<"translate" | "rotate">("translate");
  const [translationSnapMm, setTranslationSnapMm] = useState(DEFAULT_TRANSLATION_SNAP_MM);
  const [rotationSnapDeg, setRotationSnapDeg] = useState(DEFAULT_ROTATION_SNAP_DEG);
  const [motionEndpoint, setMotionEndpoint] = useState<"start" | "end">("start");
  const [loadSettings, setLoadSettings] = useState(defaultLoadSettings);
  const [referenceExample, setReferenceExample] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [switchStates, setSwitchStates] = useState<Record<string, boolean>>({});
  const [dualSwitchStates, setDualSwitchStates] = useState<Record<string, DualHallSwitchState>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [nonlinearCpuEnabled, setNonlinearCpuEnabled] = useState(false);
  const [cpuSolveProgress, setCpuSolveProgress] = useState<{ stage?: string; iteration?: number; residual?: number; elements?: number } | null>(null);
  const [materialQuality, setMaterialQuality] = useState<"preview" | "refined">("preview");
  const [motionTargets, setMotionTargets] = useState<SceneTransforms>(() => captureSceneTransforms([...initialMagnets, ...initialSensors]));
  const [motionSteps, setMotionSteps] = useState(DEFAULT_MOTION_STEPS);
  const [motionFrame, setMotionFrame] = useState(1);
  const [motionStarts, setMotionStarts] = useState<SceneTransforms | null>(null);
  const [motionFrames, setMotionFrames] = useState<MotionFrame[] | null>(null);
  const [motionPlaying, setMotionPlaying] = useState(false);
  const [motionPreparing, setMotionPreparing] = useState(false);
  const [motionProgress, setMotionProgress] = useState(0);
  const [motionError, setMotionError] = useState("");
  const [benchComparisons, setBenchComparisons] = useState<BenchComparison[]>([]);
  const [benchFileName, setBenchFileName] = useState("");
  const [benchBusy, setBenchBusy] = useState(false);
  const [hasBenchmarkWorkspace, setHasBenchmarkWorkspace] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${API}/api/health`, { signal: controller.signal }).then((response) => response.json())
      .then((health: { nonlinear_cpu?: boolean }) => setNonlinearCpuEnabled(health.nonlinear_cpu === true)).catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!nonlinearCpuEnabled || (!busy && !motionPreparing)) return;
    const controller = new AbortController();
    const poll = () => {
      void fetch(`${API}/api/material-solver/progress`, { signal: controller.signal })
        .then((response) => response.json()).then((value: { progress?: typeof cpuSolveProgress }) => {
          if (!controller.signal.aborted) setCpuSolveProgress(value.progress ?? null);
        }).catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, 2000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [busy, motionPreparing, nonlinearCpuEnabled]);
  const cadFileInput = useRef<HTMLInputElement>(null);
  const newProjectCancelButton = useRef<HTMLButtonElement>(null);
  const openProjectCloseButton = useRef<HTMLButtonElement>(null);
  const firstAddObjectButton = useRef<HTMLButtonElement>(null);
  const saveProjectForm = useRef<HTMLFormElement>(null);
  const saveNameInput = useRef<HTMLInputElement>(null);
  const validationInput = useRef<HTMLInputElement>(null);
  const benchmarkWorkspace = useRef<BenchmarkWorkspaceSnapshot | null>(null);
  const themeInitialized = useRef(false);
  const keybindsInitialized = useRef(false);
  const performanceSettingsInitialized = useRef(false);
  const sceneClipboard = useRef<SceneClipboard | null>(null);
  const sceneClipboardPasteCount = useRef(0);
  const shortcutStatusTimer = useRef<number | null>(null);
  const simulationRequest = useRef(0);
  // React useId() is deterministic across reloads. Reusing it with a reset
  // sequence counter makes the backend's latest-wins registry reject a new
  // page session as stale. A page-instance UUID keeps request ordering local
  // to the lifetime of this simulator mount.
  const [simulationClientId] = useState(createSimulationClientId);
  const motionRunId = useRef("");
  const liveSimulationAbort = useRef<SceneSimulationController | null>(null);
  const motionAbort = useRef<AbortController | null>(null);
  const sceneHistory = useRef<SceneHistory | null>(null);
  const [historyResetRevision, setHistoryResetRevision] = useState(0);
  const appliedHistoryResetRevision = useRef(0);
  const historySnapshot = useMemo<SceneHistorySnapshot>(() => ({
    magnets, softBodies, cadAssemblies, sensors, motionTargets, motionSteps, selectedId, motionEndpoint,
  }), [magnets, softBodies, cadAssemblies, sensors, motionTargets, motionSteps, selectedId, motionEndpoint]);

  useLayoutEffect(() => {
    if (appliedHistoryResetRevision.current !== historyResetRevision || !sceneHistory.current) {
      sceneHistory.current = createSceneHistory(historySnapshot);
      appliedHistoryResetRevision.current = historyResetRevision;
    } else {
      sceneHistory.current = recordSceneHistory(sceneHistory.current, historySnapshot, transformDragging);
    }
  }, [historySnapshot, historyResetRevision, transformDragging]);

  useEffect(() => {
    if (!transformDragging) return;
    const finish = () => setTransformDragging(false);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
    };
  }, [transformDragging]);

  const cadBodies = useMemo(() => flattenCadBodies(cadAssemblies), [cadAssemblies]);
  const loadMagnets = [...magnets.filter(m=>m.visible), ...cadBodies.filter(b=>b.visible && b.role==="permanent_magnet" && b.solverGeometry?.kind==="cylinder")];
  const loadTarget = loadMagnets.find(m=>m.id === loadSettings.target);
  const loadHinge = loadTarget && motionTargets[loadTarget.id]?.hinge;
  const loadRows = useMemo(()=>continuousLoadAngles(motionFrames?.flatMap(f=>f.loadRow ? [f.loadRow] : []) ?? []),[motionFrames]);
  const startTransforms = useMemo(
    () => captureSceneTransforms([...magnets, ...softBodies, ...cadBodies, ...sensors]),
    [cadBodies, magnets, softBodies, sensors],
  );
  const endpointMagnets = useMemo(
    () => motionEndpoint === "end"
      ? objectsAtMotionFrame(magnets, startTransforms, motionTargets, motionSteps, motionSteps)
      : magnets,
    [magnets, motionEndpoint, motionSteps, motionTargets, startTransforms],
  );
  const endpointSoftBodies = useMemo(
    () => motionEndpoint === "end"
      ? objectsAtMotionFrame(softBodies, startTransforms, motionTargets, motionSteps, motionSteps)
      : softBodies,
    [motionEndpoint, motionSteps, motionTargets, softBodies, startTransforms],
  );
  const endpointCadBodies = useMemo(
    () => motionEndpoint === "end"
      ? objectsAtMotionFrame(cadBodies, startTransforms, motionTargets, motionSteps, motionSteps)
      : cadBodies,
    [cadBodies, motionEndpoint, motionSteps, motionTargets, startTransforms],
  );
  const endpointSensors = useMemo(
    () => motionEndpoint === "end"
      ? objectsAtMotionFrame(sensors, startTransforms, motionTargets, motionSteps, motionSteps)
      : sensors,
    [motionEndpoint, motionSteps, motionTargets, sensors, startTransforms],
  );
  const cachedScene = motionFrames?.[motionFrame - 1] ?? null;
  const sceneMagnets = cachedScene?.magnets ?? endpointMagnets;
  const sceneSoftBodies = cachedScene?.softBodies ?? endpointSoftBodies;
  const sceneCadBodies = cachedScene?.cadBodies ?? endpointCadBodies;
  const sceneSensors = cachedScene?.sensors ?? endpointSensors;

  const selected = magnets.find((m) => m.id === selectedId) ?? null;
  const selectedSoftBody = softBodies.find((body) => body.id === selectedId) ?? null;
  const selectedCadBody = cadBodies.find((body) => body.id === selectedId) ?? null;
  const selectedSensor = sensors.find((item) => item.id === selectedId) ?? null;
  const activeSensor = selectedSensor ?? sensors[0] ?? null;
  const sensorModel = resolveSensorDefinition(
    activeSensor?.model ?? "tmag5170-a1",
    activeSensor?.packageVariant,
  );
  const selectedMaterial = selected ? getMaterial(selected.materialId) : null;
  const selectedGrade = selected ? getGrade(selected.materialId, selected.gradeId) : null;
  const selectedSoftMaterial = selectedSoftBody ? getSoftMaterial(selectedSoftBody.materialId) : null;
  const selectedMotionObject = selected ?? selectedSoftBody ?? selectedCadBody ?? selectedSensor;
  const selectedMotionTarget = selectedMotionObject
    ? motionTargets[selectedMotionObject.id] ?? { position: selectedMotionObject.position, rotation: selectedMotionObject.rotation }
    : null;
  const selectedSoftResult = selectedSoftBody
    ? simulation?.soft_material_results.find((result) => result.id === selectedSoftBody.id) ?? null
    : null;
  const selectedCadSoftResult = selectedCadBody?.role === "soft_magnetic"
    ? simulation?.soft_material_results.find((result) => result.id === selectedCadBody.id) ?? null
    : null;
  const transformEditingLocked = motionPlaying || motionPreparing || Boolean(motionFrames);
  const projectVersionRows = buildProjectVersionRows(projectVersions, loadedProjectVersionCommit);

  const chooseTheme = (nextTheme: FluxLabTheme) => {
    setTheme(nextTheme);
  };

  const closeSettings = () => {
    setRecordingKeybind(null);
    setKeybindError("");
    setSettingsOpen(false);
  };

  const toggleSettings = () => {
    if (settingsOpen) {
      setRecordingKeybind(null);
      setKeybindError("");
    }
    setSettingsOpen((open) => !open);
  };

  const chooseSettingsTab = (tab: SettingsTab) => {
    if (tab !== "keybinds") {
      setRecordingKeybind(null);
      setKeybindError("");
    }
    setSettingsTab(tab);
  };

  useEffect(() => {
    if (!themeInitialized.current) {
      themeInitialized.current = true;
      let storedTheme: FluxLabTheme = "light";
      try {
        storedTheme = window.localStorage.getItem("fluxlab-theme") === "dark" ? "dark" : "light";
      } catch {
        storedTheme = "light";
      }
      document.documentElement.dataset.theme = storedTheme;
      const frame = window.requestAnimationFrame(() => setTheme(storedTheme));
      return () => window.cancelAnimationFrame(frame);
    }
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("fluxlab-theme", theme);
    } catch {
      // The theme still applies for this session when browser storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    if (!performanceSettingsInitialized.current) {
      performanceSettingsInitialized.current = true;
      const stored = readPerformanceSettings(window.localStorage);
      setLiveFieldLinesWhileDragging(stored.liveFieldLinesWhileDragging);
      return;
    }
    writePerformanceSettings(window.localStorage, { version: 1, liveFieldLinesWhileDragging });
  }, [liveFieldLinesWhileDragging]);

  useEffect(() => {
    if (!keybindsInitialized.current) {
      keybindsInitialized.current = true;
      let storedKeybinds = cloneDefaultKeybinds();
      try {
        storedKeybinds = normalizeStoredKeybindSettings(JSON.parse(window.localStorage.getItem("fluxlab-keybinds") ?? "null"));
      } catch {
        storedKeybinds = cloneDefaultKeybinds();
      }
      const frame = window.requestAnimationFrame(() => setKeybinds(storedKeybinds));
      return () => window.cancelAnimationFrame(frame);
    }
    try {
      const storedValue = JSON.parse(window.localStorage.getItem("fluxlab-keybinds") ?? "null");
      if (!isCurrentKeybindStorage(storedValue)) {
        const migratedKeybinds = normalizeStoredKeybindSettings(storedValue);
        window.localStorage.setItem("fluxlab-keybinds", JSON.stringify(keybindStorageValue(migratedKeybinds)));
        const frame = window.requestAnimationFrame(() => setKeybinds(migratedKeybinds));
        return () => window.cancelAnimationFrame(frame);
      }
      window.localStorage.setItem("fluxlab-keybinds", JSON.stringify(keybindStorageValue(keybinds)));
    } catch {
      // Shortcuts remain active for this session when browser storage is unavailable.
    }
  }, [keybinds]);

  useEffect(() => () => {
    if (shortcutStatusTimer.current !== null) window.clearTimeout(shortcutStatusTimer.current);
  }, []);

  useEffect(() => {
    if (!newProjectDialogOpen) return;
    const frame = window.requestAnimationFrame(() => newProjectCancelButton.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [newProjectDialogOpen]);

  useEffect(() => {
    if (!openProjectDialogOpen) return;
    const frame = window.requestAnimationFrame(() => openProjectCloseButton.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [openProjectDialogOpen]);

  useEffect(() => {
    if (!addObjectMenuOpen) return;
    const frame = window.requestAnimationFrame(() => firstAddObjectButton.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [addObjectMenuOpen]);

  useEffect(() => {
    if (!saveDialogOpen) return;
    const frame = window.requestAnimationFrame(() => {
      saveNameInput.current?.focus();
      saveNameInput.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [saveDialogOpen]);

  useEffect(() => {
    let active = true;
    getProjectLibraryStatus(API, "local").then((status) => {
      if (!active) return;
      setProjectLibraryStatus(status);
      setRepositoryDraft((current) => current || (status.github_login ? `${status.github_login}/FluxLab-Projects` : ""));
    }).catch((cause) => {
      if (active) setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!((settingsOpen && settingsTab === "general") || openProjectDialogOpen)) return;
    let active = true;
    getProjectLibraryStatus(API, "full").then((status) => {
      if (active) setProjectLibraryStatus(status);
    }).catch((cause) => {
      if (active) setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [openProjectDialogOpen, settingsOpen, settingsTab]);

  useEffect(() => {
    if (!settingsOpen || settingsTab !== "history" || !projectLibraryStatus.connected) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setProjectLibraryBusy(true);
      Promise.all([getProjectHistory(API, projectId), getLibraryProjects(API)]).then(([versions, projects]) => {
        if (!active) return;
        setProjectVersions(versions);
        setLibraryProjects(projects);
      }).catch((cause) => {
        if (active) setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
      }).finally(() => {
        if (active) setProjectLibraryBusy(false);
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [projectId, projectLibraryStatus.connected, settingsOpen, settingsTab]);

  useEffect(() => {
    if (!openProjectDialogOpen || !projectLibraryStatus.connected) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setProjectLibraryBusy(true);
      setProjectLibraryError("");
      getLibraryProjects(API).then((projects) => {
        if (active) setLibraryProjects(projects);
      }).catch((cause) => {
        if (active) setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
      }).finally(() => {
        if (active) setProjectLibraryBusy(false);
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [openProjectDialogOpen, projectLibraryStatus.connected]);

  useEffect(() => {
    // Refinement belongs to the geometry it captured, including cached poses.
    // A newer scene must cancel it instead of accepting its late response.
    abortSceneSimulation(liveSimulationAbort.current, simulationClientId);
    liveSimulationAbort.current = null;
    const requestId = ++simulationRequest.current;
    if (motionFrames || motionPreparing) {
      const timer = window.setTimeout(() => setBusy(false), 0);
      return () => {
        window.clearTimeout(timer);
        abortSceneSimulation(liveSimulationAbort.current, simulationClientId);
        liveSimulationAbort.current = null;
      };
    }
    const traceLinesThisRequest = showLines && (!transformDragging || liveFieldLinesWhileDragging);
    const controller = new AbortController();
    liveSimulationAbort.current = controller;
    const busyTimer = window.setTimeout(() => {
      if (requestId === simulationRequest.current) setBusy(true);
    }, 0);
    const timer = window.setTimeout(async () => {
      try {
        const nextSimulation = await requestSimulation({
          magnets: sceneMagnets,
          softBodies: sceneSoftBodies,
          cadBodies: sceneCadBodies,
          sensors: sceneSensors,
          plane,
          planeOffset,
          showLines: traceLinesThisRequest,
          showArrows,
          quality: "preview",
          signal: controller.signal,
          requestContext: {
            client_id: simulationClientId,
            sequence: requestId,
            purpose: "live",
            run_id: transformDragging ? "viewport-drag" : "live-scene",
          },
        });
        if (requestId !== simulationRequest.current) return;
        setSimulation((current) => traceLinesThisRequest
          ? nextSimulation
          : { ...nextSimulation, lines: current?.lines ?? [] });
        setFieldLinesStale(showLines && !traceLinesThisRequest);
        setMaterialQuality(nextSimulation.material_solver.quality);
        setSwitchStates((current) => {
          let next = current;
          sceneSensors.filter((sensor) => sensor.model === "tmag5231-a1c").forEach((sensor) => {
            const field = nextSimulation.sensor_fields[sensor.id]?.local;
            if (!field) return;
            const active = calculateTmag5231(field, current[sensor.id] ?? false).active;
            if (active !== (current[sensor.id] ?? false)) next = { ...next, [sensor.id]: active };
          });
          return next;
        });
        setDualSwitchStates((current) => {
          let next = current;
          sceneSensors.filter((sensor) => sensor.model === "tmag5133-d5d" || sensor.model === "tmag5134-b5d").forEach((sensor) => {
            const field = nextSimulation.sensor_fields[sensor.id]?.local;
            if (!field) return;
            const previous = current[sensor.id] ?? { positive: false, negative: false };
            const result = sensor.model === "tmag5133-d5d"
              ? calculateTmag5133(field, previous)
              : calculateTmag5134(field, previous);
            const state = { positive: result.positive.active, negative: result.negative.active };
            if (state.positive !== previous.positive || state.negative !== previous.negative) {
              next = { ...next, [sensor.id]: state };
            }
          });
          return next;
        });
        setError("");
      } catch (cause) {
        if ((cause as Error).name !== "AbortError" && !/obsolete_simulation_request/.test(String(cause)) && requestId === simulationRequest.current) {
          setError(simulationFailureMessage("Material solve failed", cause));
        }
      } finally {
        if (liveSimulationAbort.current === controller) liveSimulationAbort.current = null;
        if (requestId === simulationRequest.current) setBusy(false);
      }
    }, 160);
    return () => {
      window.clearTimeout(busyTimer);
      window.clearTimeout(timer);
      controller.abort();
      abortSceneSimulation(liveSimulationAbort.current, simulationClientId);
      liveSimulationAbort.current = null;
    };
  }, [sceneMagnets, sceneSoftBodies, sceneCadBodies, sceneSensors, plane, planeOffset, showLines, showArrows, transformDragging, liveFieldLinesWhileDragging, motionFrames, motionPreparing, simulationClientId]);

  useEffect(() => {
    if (!motionPlaying || !motionFrames || motionFrame >= motionSteps) return;
    const timer = window.setTimeout(() => {
      const nextFrame = Math.min(motionSteps, motionFrame + 1);
      const frame = motionFrames[nextFrame - 1];
      if (!frame) return;
      setSimulation(frame.simulation);
      setMotionFrame(nextFrame);
      if (nextFrame >= motionSteps) setMotionPlaying(false);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [motionFrame, motionFrames, motionPlaying, motionSteps]);

  const invalidateMotionRun = () => {
    setMotionError("");
    motionAbort.current?.abort();
    void cancelSimulationRun(simulationClientId, motionRunId.current);
    motionAbort.current = null;
    setMotionPlaying(false);
    setMotionPreparing(false);
    setMotionProgress(0);
    setMotionStarts(null);
    setMotionFrames(null);
    setMotionFrame(1);
  };

  const updateMagnet = (id: string, patch: Partial<Magnet>) => {
    invalidateMotionRun();
    setMagnets((items) => items.map((m) => m.id === id ? { ...m, ...patch } : m));
    const original = magnets.find(m=>m.id===id);
    if (original && (patch.position || patch.rotation)) {
      setMotionTargets(current => {
        const hinge=current[id]?.hinge;
        return hinge ? {...current,[id]:transformAlongHinge({...original,...patch},hinge,1)} : current;
      });
    }
  };

  const configureLoad = (patch: Partial<LoadSettings>) => {
    invalidateMotionRun();
    setLoadSettings(s=>({...s,...patch}));
  };

  const updateSoftBody = (id: string, patch: Partial<SoftMagneticBody>) => {
    invalidateMotionRun();
    setSoftBodies((items) => items.map((body) => body.id === id ? { ...body, ...patch } : body));
  };

  const updateImportedCadBody = (id: string, patch: Partial<CadBody> | ((body: CadBody) => CadBody)) => {
    invalidateMotionRun();
    setCadAssemblies((assemblies) => updateCadBody(assemblies, id, patch));
  };

  const updateMotionTarget = (id: string, patch: Partial<MagnetTransform>) => {
    const object = magnets.find((item) => item.id === id)
      ?? softBodies.find((item) => item.id === id)
      ?? cadBodies.find((item) => item.id === id)
      ?? sensors.find((item) => item.id === id);
    if (!object) return;
    setMotionFrames(null);
    setMotionPlaying(false);
    setMotionFrame(1);
    setMotionTargets((current) => {
      const target = current[id] ?? { position: object.position, rotation: object.rotation };
      return { ...current, [id]: { ...target, hinge:undefined, ...patch } };
    });
  };

  const showMotionFrame = (frame: number) => {
    if (!motionFrames) return;
    const nextFrame = Math.min(motionSteps, Math.max(1, Math.round(frame)));
    const cached = motionFrames[nextFrame - 1];
    if (!cached) return;
    setMotionPlaying(false);
    setMotionFrame(nextFrame);
    setSimulation(cached.simulation);
  };

  const showMotionEndpoint = (endpoint: "start" | "end") => {
    if (motionPreparing) return;
    setMotionPlaying(false);
    setMotionFrames(null);
    setMotionStarts(null);
    setMotionFrame(1);
    setMotionProgress(0);
    setMotionEndpoint(endpoint);
  };

  const updateMotionSteps = (value: number) => {
    if (motionPreparing) return;
    const nextSteps = normalizeMotionSteps(value);
    setMotionPlaying(false);
    setMotionSteps(nextSteps);
    setMotionFrame(1);
    setMotionFrames(null);
    setMotionStarts(null);
    setMotionProgress(0);
  };

  const precomputeMotionSimulation = async (quality: "preview" | "refined") => {
    if (motionPreparing) return;
    setMotionError("");
    // A scene edit schedules a debounced live solve. Cancel it before starting
    // the frame sequence so the backend receives one ordered workload instead
    // of a live solve racing the material solve for frame 1.
    abortSceneSimulation(liveSimulationAbort.current, simulationClientId);
    liveSimulationAbort.current = null;
    simulationRequest.current += 1;
    setBusy(false);
    const startMagnets = motionStarts
      ? objectsAtMotionFrame(magnets, motionStarts, motionTargets, 1, motionSteps)
      : magnets;
    const startSoftBodies = motionStarts
      ? objectsAtMotionFrame(softBodies, motionStarts, motionTargets, 1, motionSteps)
      : softBodies;
    const startCadBodies = motionStarts
      ? objectsAtMotionFrame(cadBodies, motionStarts, motionTargets, 1, motionSteps)
      : cadBodies;
    const startSensors = motionStarts
      ? objectsAtMotionFrame(sensors, motionStarts, motionTargets, 1, motionSteps)
      : sensors;
    const starts = motionStarts ?? captureSceneTransforms([...startMagnets, ...startSoftBodies, ...startCadBodies, ...startSensors]);
    const controller = new AbortController();
    const runId = `${simulationClientId}-motion-${++simulationRequest.current}`;
    motionRunId.current = runId;
    motionAbort.current = controller;
    setMotionPlaying(false);
    setMotionPreparing(true);
    setMotionProgress(0);
    setError("");
    try {
      const frames = new Array<MotionFrame>(motionSteps);
      const analysis = loadTarget ? loadSettings : defaultLoadSettings();
      const targets = studyTargets(analysis, motionTargets);
      let nextFrame = 1;
      let completed = 0;
      const solveFrame = async (frameNumber: number) => {
        const frameMagnets = objectsAtMotionFrame(startMagnets, starts, targets, frameNumber, motionSteps);
        const frameSoftBodies = objectsAtMotionFrame(startSoftBodies, starts, targets, frameNumber, motionSteps);
        const frameCadBodies = objectsAtMotionFrame(startCadBodies, starts, targets, frameNumber, motionSteps);
        const frameSensors = objectsAtMotionFrame(startSensors, starts, targets, frameNumber, motionSteps);
        const meta = analysis.target ? frameLoad(analysis,loadHinge,frameNumber,motionSteps) : null;
        const frameSimulation = await requestSimulation({
          motionLoad: meta?.request,
          magnets: frameMagnets,
          softBodies: frameSoftBodies,
          cadBodies: frameCadBodies,
          sensors: frameSensors,
          plane,
          planeOffset,
          showLines,
          showArrows,
          quality,
          signal: controller.signal,
          requestContext: {
            client_id: simulationClientId,
            sequence: frameNumber,
            purpose: quality === "refined" ? "refine" : "motion",
            run_id: runId,
          },
        });
        if (controller.signal.aborted || motionAbort.current !== controller) return;
        const load = frameSimulation.motion_load;
        if (meta && (!load || load.target_id!==analysis.target || !Number.isFinite(load.axis_torque_nmm))) {
          throw new Error("Missing requested torque. Check that the running API includes motion load analysis.");
        }
        const measuredBody = meta && [...frameMagnets,...frameCadBodies].find(b=>b.id===analysis.target);
        const angle = meta?.angle ?? (meta && measuredBody ? rotationOnAxis(starts[analysis.target].rotation,measuredBody.rotation,meta.request.axis) : null);
        const loadRow = meta && load ? {frame:frameNumber, progress:meta.progress, phase:meta.phase, angle,
          load, restoring: meta.restoringSign === null ? null : meta.restoringSign*load.axis_torque_nmm,
          validity:[frameSimulation.material_solver.qualification ?? frameSimulation.material_solver.mode,
            ...frameSimulation.soft_material_results.map(r=>r.validity)].join(";")} : undefined;
        frames[frameNumber - 1] = {loadRow, magnets: frameMagnets, softBodies: frameSoftBodies, cadBodies: frameCadBodies, sensors: frameSensors, simulation: frameSimulation };
        completed += 1;
        setMotionProgress(completed / motionSteps);
      };
      const worker = async () => {
        while (!controller.signal.aborted) {
          const frameNumber = nextFrame;
          nextFrame += 1;
          if (frameNumber > motionSteps) return;
          await solveFrame(frameNumber);
        }
      };
      const concurrency = startSoftBodies.some((body) => body.visible)
        || startCadBodies.some((body) => body.visible && body.role === "soft_magnetic") ? 1 : 2;
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      if (controller.signal.aborted) return;
      setMotionStarts(starts);
      setMotionFrames(frames);
      setMotionFrame(1);
      setSimulation(frames[0].simulation);
      setMaterialQuality(quality);
      setMotionEndpoint("start");
    } catch (cause) {
      if (!controller.signal.aborted && motionAbort.current === controller) {
        controller.abort();
        void cancelSimulationRun(simulationClientId, runId);
        const message=simulationFailureMessage("Motion preparation failed", cause);
        setError(message);
        setMotionError(message);
      }
    } finally {
      if (motionAbort.current === controller) {
        motionAbort.current = null;
        setMotionPreparing(false);
      }
      if (motionRunId.current === runId) motionRunId.current = "";
    }
  };

  const toggleMotionSimulation = () => {
    if (motionPlaying) {
      setMotionPlaying(false);
      return;
    }
    if (!motionFrames) {
      void precomputeMotionSimulation("preview");
      return;
    }
    if (motionFrame >= motionSteps) showMotionFrame(1);
    window.setTimeout(() => setMotionPlaying(true), 0);
  };

  const cancelMotionPreparation = () => {
    motionAbort.current?.abort();
    void cancelSimulationRun(simulationClientId, motionRunId.current);
    motionAbort.current = null;
    setMotionPreparing(false);
    setMotionProgress(0);
  };

  const refineCurrentScene = async () => {
    if (busy || motionPreparing) return;
    abortSceneSimulation(liveSimulationAbort.current, simulationClientId);
    const requestId = ++simulationRequest.current;
    const controller: SceneSimulationController = new AbortController();
    controller.runId = `refine-current-${requestId}`;
    liveSimulationAbort.current = controller;
    setBusy(true);
    try {
      const next = await requestSimulation({
        magnets: sceneMagnets,
        softBodies: sceneSoftBodies,
        cadBodies: sceneCadBodies,
        sensors: sceneSensors,
        plane,
        planeOffset,
        showLines,
        showArrows,
        quality: "refined",
        signal: controller.signal,
        requestContext: {
          client_id: simulationClientId,
          sequence: requestId,
          purpose: "refine",
          run_id: controller.runId,
        },
      });
      if (controller.signal.aborted || requestId !== simulationRequest.current) return;
      setSimulation(next);
      setMaterialQuality("refined");
      setError("");
    } catch (cause) {
      if (!controller.signal.aborted && requestId === simulationRequest.current) {
        setError(simulationFailureMessage("Refined solve failed", cause));
      }
    } finally {
      if (liveSimulationAbort.current === controller) liveSimulationAbort.current = null;
      if (requestId === simulationRequest.current) setBusy(false);
    }
  };

  const resetMotionSimulation = () => {
    if (motionFrames) showMotionFrame(1);
  };

  const updateMagnetMaterial = (id: string, patch: Partial<MaterialSettings>) => {
    invalidateMotionRun();
    setMagnets((items) => items.map((magnet) => {
      if (magnet.id !== id) return magnet;
      const settings = normalizeMaterialSettings({ ...magnet, ...patch });
      return {
        ...magnet,
        ...settings,
        remanence: Number(materialRemanence(settings, magnet.remanence).toFixed(3)),
      };
    }));
  };
  const updateSensor = (id: string, patch: Partial<Sensor>) => {
    invalidateMotionRun();
    if (patch.model !== undefined) {
      setSwitchStates((current) => Object.fromEntries(Object.entries(current).filter(([sensorId]) => sensorId !== id)));
      setDualSwitchStates((current) => Object.fromEntries(Object.entries(current).filter(([sensorId]) => sensorId !== id)));
    }
    setSensors((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  const updateViewportMagnetTransform = (id: string, patch: Partial<MagnetTransform>) => {
    if (motionEndpoint === "end") updateMotionTarget(id, patch);
    else updateMagnet(id, patch);
  };

  const updateViewportSoftBodyTransform = (id: string, patch: Partial<MagnetTransform>) => {
    if (motionEndpoint === "end") updateMotionTarget(id, patch);
    else updateSoftBody(id, patch);
  };

  const updateViewportCadBodyTransform = (id: string, patch: Partial<MagnetTransform>) => {
    if (motionEndpoint === "end") updateMotionTarget(id, { ...patch, hinge: undefined });
    else updateImportedCadBody(id, patch);
  };

  const updateCadHingeAngle = (body: CadBody, target: MagnetTransform, angleDeg: number) => {
    if (!target.hinge) return;
    const hinge = { ...target.hinge, angleDeg: Math.max(-180, Math.min(180, angleDeg)) };
    const end = transformAlongHinge(
      { position: body.position, rotation: body.rotation },
      hinge,
      1,
    );
    updateMotionTarget(body.id, { position: end.position, rotation: end.rotation, hinge });
  };

  const setNativeHinge = (magnet: Magnet, hinge: NonNullable<MagnetTransform["hinge"]>) => {
    const length=Math.hypot(...hinge.axis);
    if (length<1e-12 || !Number.isFinite(length)) { setError("A hinge requires a nonzero axis."); return; }
    updateMotionTarget(magnet.id,transformAlongHinge(magnet,{...hinge,axis:hinge.axis.map(v=>v/length) as Vec3},1));
  };

  const updateViewportSensorTransform = (id: string, patch: Partial<MagnetTransform>) => {
    if (motionEndpoint === "end") updateMotionTarget(id, patch);
    else updateSensor(id, patch);
  };

  const addSensor = () => {
    const id = `sensor-${crypto.randomUUID()}`;
    const index = sensors.length + 1;
    const next: Sensor = {
      id,
      name: `Sensor probe ${index}`,
      position: [0, Math.min(8, (index - 1) * 3), -4],
      rotation: [0, 0, 0],
      model: "tmag5170-a1",
      hallRange: 50,
      hallRanges: [50, 50, 50],
      supplyVoltage: 5,
    };
    invalidateMotionRun();
    setSensors((items) => [...items, next]);
    setMotionTargets((current) => ({
      ...current,
      [id]: { position: [...next.position] as Vec3, rotation: [...next.rotation] as Vec3 },
    }));
    setSelectedId(id);
  };
  const addMagnet = (shape: Shape) => {
    const id = `magnet-${crypto.randomUUID()}`;
    const next: Magnet = {
      id,
      name: shape === "cylinder" ? "Cylinder magnet" : "Block magnet",
      shape,
      position: [0, 0, 3],
      rotation: [0, 0, 0],
      dimensions: shape === "cylinder" ? [5, 3] : [5, 4, 3],
      remanence: defaultRemanence,
      ...DEFAULT_MATERIAL_SETTINGS,
      polarity: 1,
      visible: true,
    };
    invalidateMotionRun();
    setMagnets((items) => [...items, next]);
    setMotionTargets((current) => ({ ...current, [id]: { position: [...next.position] as Vec3, rotation: [...next.rotation] as Vec3 } }));
    setSelectedId(id);
  };

  const addSoftBody = () => {
    const next = softBodyFromMaterial(DEFAULT_SOFT_MATERIAL, {
      name: `Soft plate ${softBodies.length + 1}`,
      position: [0, 0, -1],
    });
    invalidateMotionRun();
    setSoftBodies((items) => [...items, next]);
    setMotionTargets((current) => ({
      ...current,
      [next.id]: { position: [...next.position] as Vec3, rotation: [...next.rotation] as Vec3 },
    }));
    setSelectedId(next.id);
  };

  const importCadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setCadImportBusy(true);
    setCadImportError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`${API}/api/cad/import`, { method: "POST", body: form });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(payload?.detail ?? `CAD service returned ${response.status}`);
      }
      const assembly = parseCadImportResponse(await response.json());
      const suggested = {
        ...assembly,
        bodies: assembly.bodies.map((body) => {
          const name = body.name.toLowerCase();
          if (/magnet|ndfeb|neodymium|smco|alnico/.test(name)) return { ...body, role: "permanent_magnet" as const };
          if (/steel|iron|ferrite|hiperco|hymu|mu[- ]?metal/.test(name)) return { ...body, role: "soft_magnetic" as const };
          if (/pla|petg/.test(name)) return applyCadStructuralMaterial(body, name.includes("petg") ? "petg" : "pla");
          return body;
        }),
      };
      setCadImportDraft(suggested);
    } catch (cause) {
      setCadImportError(cause instanceof Error ? cause.message : String(cause));
      setCadImportDraft(null);
    } finally {
      setCadImportBusy(false);
    }
  };

  const updateCadImportDraftBody = (id: string, update: Partial<CadBody> | ((body: CadBody) => CadBody)) => {
    setCadImportDraft((draft) => draft ? updateCadBody([draft], id, update)[0] : draft);
  };

  const addCadImportToScene = () => {
    if (!cadImportDraft) return;
    invalidateMotionRun();
    setCadAssemblies((assemblies) => [...assemblies, cadImportDraft]);
    setMotionTargets((current) => ({
      ...current,
      ...Object.fromEntries(cadImportDraft.bodies.map((body) => [body.id, {
        position: [...body.position] as Vec3,
        rotation: [...body.rotation] as Vec3,
      }])),
    }));
    setSelectedId(cadImportDraft.bodies[0]?.id ?? "");
    setCadImportDraft(null);
    setCadImportError("");
  };

  const addObjectFromMenu = (kind: AddObjectKind) => {
    setAddObjectMenuOpen(false);
    if (kind === "cylinder" || kind === "cuboid") addMagnet(kind);
    else if (kind === "soft-body") addSoftBody();
    else if (kind === "sensor") addSensor();
    else window.setTimeout(() => cadFileInput.current?.click(), 0);
  };

  const duplicate = () => {
    if (!selected) return;
    const id = `magnet-${crypto.randomUUID()}`;
    const copy = { ...selected, id, name: `${selected.name} copy`, position: selected.position.map((v, i) => v + (i === 0 ? 2 : 0)) as Vec3 };
    const sourceTarget = motionTargets[selected.id] ?? { position: selected.position, rotation: selected.rotation };
    invalidateMotionRun();
    setMagnets((items) => [...items, copy]);
    setMotionTargets((current) => ({
      ...current,
      [id]: {
        position: sourceTarget.position.map((value, index) => value + (index === 0 ? 2 : 0)) as Vec3,
        rotation: [...sourceTarget.rotation] as Vec3,
        ...(sourceTarget.hinge ? {hinge:{...sourceTarget.hinge,pivot:[sourceTarget.hinge.pivot[0]+2,...sourceTarget.hinge.pivot.slice(1)] as Vec3}} : {}),
      },
    }));
    setSelectedId(id);
  };

  const duplicateSoftBody = () => {
    if (!selectedSoftBody) return;
    const id = `soft-body-${crypto.randomUUID()}`;
    const copy: SoftMagneticBody = {
      ...selectedSoftBody,
      id,
      name: `${selectedSoftBody.name} copy`,
      position: selectedSoftBody.position.map((value, index) => value + (index === 0 ? 2 : 0)) as Vec3,
    };
    const sourceTarget = motionTargets[selectedSoftBody.id] ?? {
      position: selectedSoftBody.position,
      rotation: selectedSoftBody.rotation,
    };
    invalidateMotionRun();
    setSoftBodies((items) => [...items, copy]);
    setMotionTargets((current) => ({
      ...current,
      [id]: {
        position: sourceTarget.position.map((value, index) => value + (index === 0 ? 2 : 0)) as Vec3,
        rotation: [...sourceTarget.rotation] as Vec3,
      },
    }));
    setSelectedId(id);
  };

  const announceShortcut = (message: string) => {
    if (shortcutStatusTimer.current !== null) window.clearTimeout(shortcutStatusTimer.current);
    setShortcutStatus(message);
    shortcutStatusTimer.current = window.setTimeout(() => {
      setShortcutStatus("");
      shortcutStatusTimer.current = null;
    }, 1600);
  };

  const restoreSceneEdit = (direction: "undo" | "redo") => {
    if (transformDragging || motionPreparing || motionPlaying) {
      announceShortcut("Finish dragging, preparing, or playing before undoing scene edits");
      return;
    }
    const current = recordSceneHistory(sceneHistory.current ?? createSceneHistory(historySnapshot), historySnapshot);
    const restored = direction === "undo" ? undoSceneHistory(current) : redoSceneHistory(current);
    sceneHistory.current = restored;
    if (restored === current) {
      announceShortcut(direction === "undo" ? "Nothing to undo" : "Nothing to redo");
      return;
    }
    abortSceneSimulation(liveSimulationAbort.current, simulationClientId);
    simulationRequest.current += 1;
    invalidateMotionRun();
    const state = restored.present;
    setMagnets(state.magnets);
    setSoftBodies(state.softBodies);
    setCadAssemblies(state.cadAssemblies);
    setSensors(state.sensors);
    setMotionTargets(state.motionTargets);
    setMotionSteps(state.motionSteps);
    setSelectedId(state.selectedId);
    setMotionEndpoint(state.motionEndpoint);
    setSwitchStates({});
    setDualSwitchStates({});
    setMaterialQuality("preview");
    setError("");
    announceShortcut(direction === "undo" ? "Undid scene edit" : "Redid scene edit");
  };

  const copySelectedObject = () => {
    if (selected) {
      sceneClipboard.current = cloneSceneClipboard({
        kind: "magnet",
        object: selected,
        target: motionTargets[selected.id] ?? { position: selected.position, rotation: selected.rotation },
      });
      sceneClipboardPasteCount.current = 0;
      return selected.name;
    }
    if (selectedSoftBody) {
      sceneClipboard.current = cloneSceneClipboard({
        kind: "soft-body",
        object: selectedSoftBody,
        target: motionTargets[selectedSoftBody.id] ?? { position: selectedSoftBody.position, rotation: selectedSoftBody.rotation },
      });
      sceneClipboardPasteCount.current = 0;
      return selectedSoftBody.name;
    }
    if (selectedCadBody) {
      sceneClipboard.current = cloneSceneClipboard({
        kind: "cad-body",
        object: selectedCadBody,
        target: motionTargets[selectedCadBody.id] ?? { position: selectedCadBody.position, rotation: selectedCadBody.rotation },
      });
      sceneClipboardPasteCount.current = 0;
      return selectedCadBody.name;
    }
    if (selectedSensor) {
      sceneClipboard.current = cloneSceneClipboard({
        kind: "sensor",
        object: selectedSensor,
        target: motionTargets[selectedSensor.id] ?? { position: selectedSensor.position, rotation: selectedSensor.rotation },
      });
      sceneClipboardPasteCount.current = 0;
      return selectedSensor.name;
    }
    return null;
  };

  const pasteSceneObject = (): { state: "pasted"; name: string } | { state: "empty" | "locked" } => {
    const clipboard = sceneClipboard.current;
    if (!clipboard) return { state: "empty" };
    if (transformEditingLocked) return { state: "locked" };

    invalidateMotionRun();
    const idPrefix = clipboard.kind === "magnet" ? "magnet" : clipboard.kind === "soft-body" ? "soft-body" : clipboard.kind === "cad-body" ? "cad-body" : "sensor";
    const id = `${idPrefix}-${crypto.randomUUID()}`;
    const names = [...magnets, ...softBodies, ...cadBodies, ...sensors].map((item) => item.name);
    const pasted = pasteSceneClipboard(clipboard, id, names, 2 * (sceneClipboardPasteCount.current + 1));

    if (pasted.kind === "magnet") {
      setMagnets((items) => [...items, pasted.object]);
    } else if (pasted.kind === "soft-body") {
      setSoftBodies((items) => [...items, pasted.object]);
    } else if (pasted.kind === "cad-body") {
      setCadAssemblies((assemblies) => {
        if (assemblies.some((assembly) => assembly.id === pasted.object.assemblyId)) {
          return assemblies.map((assembly) => assembly.id === pasted.object.assemblyId
            ? { ...assembly, bodies: [...assembly.bodies, pasted.object] }
            : assembly);
        }
        const assemblyId = `cad-assembly-${crypto.randomUUID()}`;
        pasted.object.assemblyId = assemblyId;
        return [...assemblies, {
          id: assemblyId,
          name: `${pasted.object.sourceFileName.replace(/\.(?:stp|step)$/i, "")} copies`,
          sourceFileName: pasted.object.sourceFileName,
          sourceFormat: "step",
          sourceSha256: "clipboard-copy",
          unit: "mm",
          importedAt: new Date().toISOString(),
          mesher: "Copied from an imported FluxLab body",
          boundsMm: structuredClone(pasted.object.boundsMm),
          warnings: ["The source assembly was removed before this CAD body was pasted."],
          bodies: [pasted.object],
        }];
      });
    } else {
      setSensors((items) => [...items, pasted.object]);
    }
    setMotionTargets((current) => ({ ...current, [id]: pasted.target }));
    setSelectedId(id);
    sceneClipboardPasteCount.current += 1;
    return { state: "pasted", name: pasted.object.name };
  };

  const deleteSelectedObject = () => {
    const object = selected ?? selectedSoftBody ?? selectedCadBody ?? selectedSensor;
    if (!object) return null;
    invalidateMotionRun();
    if (selected) setMagnets((items) => items.filter((item) => item.id !== selected.id));
    else if (selectedSoftBody) setSoftBodies((items) => items.filter((item) => item.id !== selectedSoftBody.id));
    else if (selectedCadBody) setCadAssemblies((assemblies) => removeCadBody(assemblies, selectedCadBody.id));
    else {
      setSensors((items) => items.filter((item) => item.id !== object.id));
      setSwitchStates((current) => Object.fromEntries(Object.entries(current).filter(([sensorId]) => sensorId !== object.id)));
      setDualSwitchStates((current) => Object.fromEntries(Object.entries(current).filter(([sensorId]) => sensorId !== object.id)));
    }
    setMotionTargets((current) => Object.fromEntries(Object.entries(current).filter(([objectId]) => objectId !== object.id)));
    setSelectedId("");
    return object.name;
  };

  const deleteMagnet = (id: string) => {
    invalidateMotionRun();
    setMagnets((items) => items.filter((magnet) => magnet.id !== id));
    setMotionTargets((current) => Object.fromEntries(Object.entries(current).filter(([magnetId]) => magnetId !== id)));
    setSelectedId("");
  };

  const updateMagnetDimension = (id: string, index: number, value: number) => {
    const magnet = magnets.find((item) => item.id === id);
    if (!magnet) return;
    const dimensions = [...magnet.dimensions];
    dimensions[index] = value;
    updateMagnet(id, { dimensions });
  };

  const deleteSoftBody = (id: string) => {
    invalidateMotionRun();
    setSoftBodies((items) => items.filter((body) => body.id !== id));
    setMotionTargets((current) => Object.fromEntries(Object.entries(current).filter(([objectId]) => objectId !== id)));
    setSelectedId("");
  };

  const deleteImportedCadBody = (id: string) => {
    invalidateMotionRun();
    setCadAssemblies((assemblies) => removeCadBody(assemblies, id));
    setMotionTargets((current) => Object.fromEntries(Object.entries(current).filter(([objectId]) => objectId !== id)));
    setSelectedId("");
  };

  const deleteSensor = (id: string) => {
    invalidateMotionRun();
    setSensors((items) => items.filter((item) => item.id !== id));
    setMotionTargets((current) => Object.fromEntries(Object.entries(current).filter(([objectId]) => objectId !== id)));
    setSelectedId("");
  };

  const loadReferenceBenchmark = (id: string) => {
    const benchmark = getReferenceBenchmark(id);
    if (!benchmark) return;
    setHistoryResetRevision((revision) => revision + 1);
    if (!benchmarkWorkspace.current) {
      benchmarkWorkspace.current = cloneBenchmarkWorkspace({
        magnets,
        softBodies,
        cadAssemblies,
        sensors,
        selectedId,
        plane,
        planeOffset,
        showLines,
        showArrows,
        showMeshDebug,
        showSensitiveAxes,
        transformMode,
        translationSnapMm,
        rotationSnapDeg,
        motionEndpoint,
        motionTargets,
        motionSteps,
        switchStates,
        dualSwitchStates,
        referenceExample,
      });
      setHasBenchmarkWorkspace(true);
    }
    const example = instantiateReferenceBenchmark(benchmark);
    const defaultSample = benchmark.samples[benchmark.defaultSample];
    invalidateMotionRun();
    setSimulation(null);
    setMagnets(example.magnets);
    setSoftBodies([]);
    setCadAssemblies([]);
    setSensors(example.sensors);
    setMotionTargets(captureSceneTransforms([...example.magnets, ...example.sensors]));
    setLoadSettings(defaultLoadSettings());
    setMotionEndpoint("start");
    setSelectedId(defaultSample.sensorId ?? benchmark.selectedSensorId);
    setPlane(benchmark.plane);
    setPlaneOffset(benchmark.planeOffset);
    setShowLines(true);
    setShowArrows(true);
    setShowMeshDebug(false);
    setShowSensitiveAxes(false);
    setSwitchStates({});
    setDualSwitchStates({});
    setReferenceExample(benchmark.id);
    setError("");
  };

  const removeReferenceBenchmark = () => {
    setHistoryResetRevision((revision) => revision + 1);
    const snapshot = benchmarkWorkspace.current;
    benchmarkWorkspace.current = null;
    setHasBenchmarkWorkspace(false);
    invalidateMotionRun();
    setSimulation(null);
    setMaterialQuality("preview");
    setError("");
    if (!snapshot) {
      setReferenceExample(null);
      return;
    }

    const restored = cloneBenchmarkWorkspace(snapshot);
    setMagnets(restored.magnets);
    setSoftBodies(restored.softBodies);
    setCadAssemblies(restored.cadAssemblies);
    setSensors(restored.sensors);
    setSelectedId(restored.selectedId);
    setPlane(restored.plane);
    setPlaneOffset(restored.planeOffset);
    setShowLines(restored.showLines);
    setShowArrows(restored.showArrows);
    setShowMeshDebug(restored.showMeshDebug);
    setShowSensitiveAxes(restored.showSensitiveAxes);
    setTransformMode(restored.transformMode);
    setTranslationSnapMm(restored.translationSnapMm);
    setRotationSnapDeg(restored.rotationSnapDeg);
    setMotionEndpoint(restored.motionEndpoint);
    setMotionTargets(restored.motionTargets);
    setLoadSettings(defaultLoadSettings());
    setMotionSteps(restored.motionSteps);
    setSwitchStates(restored.switchStates);
    setDualSwitchStates(restored.dualSwitchStates);
    setReferenceExample(restored.referenceExample);
  };

  const setReferenceSweepPosition = (sample: BenchmarkSample) => {
    const benchmark = getReferenceBenchmark(referenceExample);
    if (!benchmark) return;
    invalidateMotionRun();
    setMagnets((items) => items.map((magnet) => {
      if (magnet.id !== benchmark.movingMagnetId) return magnet;
      const position = [...magnet.position] as Vec3;
      position[benchmark.movementAxis] = sample.positionMm;
      return { ...magnet, position };
    }));
    setSelectedId(sample.sensorId ?? benchmark.selectedSensorId);
  };

  const buildProjectSnapshot = (name: string, savedAt?: string | null) => {
    const normalizedName = normalizeProjectName(name);
    const benchmark = getReferenceBenchmark(referenceExample);
    return createFluxLabProject({
      projectId,
      projectName: normalizedName,
      savedAt,
      magnets,
      softBodies,
      cadAssemblies,
      sensors,
      plane,
      planeOffset,
      translationSnapMm,
      rotationSnapDeg,
      motionSteps,
      motionTargets,
      motionStarts,
      referenceId: benchmark?.id,
    });
  };

  const downloadProject = async (name: string, savedAt: string) => {
    const normalizedName = normalizeProjectName(name);
    const project = buildProjectSnapshot(normalizedName, savedAt);
    const blob = await encodeFluxLabProject(project);
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = projectDownloadFileName(normalizedName);
    link.click();
    URL.revokeObjectURL(url);
  };

  const openSaveDialog = () => {
    setSaveNameDraft(projectName);
    setSaveProjectError("");
    setSaveDialogOpen(true);
  };

  const openProjectDialog = () => {
    setProjectLibraryError("");
    setOpenProjectError("");
    setOpenProjectDialogOpen(true);
  };

  const showGitHubConnectionSettings = () => {
    setOpenProjectDialogOpen(false);
    setSettingsTab("general");
    setSettingsOpen(true);
  };

  const confirmNewProject = () => {
    setHistoryResetRevision((revision) => revision + 1);
    const freshMagnets = structuredClone(initialMagnets);
    const freshSensors = structuredClone(initialSensors);
    abortSceneSimulation(liveSimulationAbort.current, simulationClientId);
    liveSimulationAbort.current = null;
    simulationRequest.current += 1;
    invalidateMotionRun();
    benchmarkWorkspace.current = null;
    sceneClipboard.current = null;
    sceneClipboardPasteCount.current = 0;
    if (shortcutStatusTimer.current !== null) window.clearTimeout(shortcutStatusTimer.current);
    shortcutStatusTimer.current = null;

    setNewProjectDialogOpen(false);
    setOpenProjectDialogOpen(false);
    setOpenProjectError("");
    setAddObjectMenuOpen(false);
    setSaveDialogOpen(false);
    setSettingsOpen(false);
    setSettingsTab("general");
    setProjectId(createProjectId());
    setProjectName(DEFAULT_PROJECT_NAME);
    setLastSavedAt(null);
    setSaveNameDraft(DEFAULT_PROJECT_NAME);
    setSaveProjectError("");
    setProjectVersions([]);
    setLoadedProjectVersionCommit(null);
    setProjectLibraryError("");
    setProjectLibraryMessage("");
    setRecordingKeybind(null);
    setKeybindError("");
    setShortcutStatus("");

    setMagnets(freshMagnets);
    setSoftBodies([]);
    setCadAssemblies([]);
    setCadImportDraft(null);
    setCadImportError("");
    setSensors(freshSensors);
    setSelectedId(freshMagnets[0]?.id ?? freshSensors[0]?.id ?? "");
    setPlane("xy");
    setPlaneOffset(0);
    setShowLines(true);
    setShowArrows(true);
    setShowMeshDebug(false);
    setShowSensitiveAxes(false);
    setTransformMode("translate");
    setTranslationSnapMm(DEFAULT_TRANSLATION_SNAP_MM);
    setRotationSnapDeg(DEFAULT_ROTATION_SNAP_DEG);
    setMaterialQuality("preview");
    setSimulation(null);
    setBusy(true);
    setError("");

    setMotionTargets(captureSceneTransforms([...freshMagnets, ...freshSensors]));
    setLoadSettings(defaultLoadSettings());
    setMotionSteps(DEFAULT_MOTION_STEPS);
    setMotionEndpoint("start");
    setSwitchStates({});
    setDualSwitchStates({});
    setReferenceExample(null);
    setBenchComparisons([]);
    setBenchFileName("");
    setBenchBusy(false);
    setHasBenchmarkWorkspace(false);
    if (fileInput.current) fileInput.current.value = "";
    if (cadFileInput.current) cadFileInput.current.value = "";
    if (validationInput.current) validationInput.current.value = "";
  };

  const saveProjectWithName = async (name: string, quickSave = false) => {
    if (saveProjectBusy) return false;
    const normalizedName = normalizeProjectName(name);
    setSaveProjectBusy(true);
    setSaveProjectError("");
    try {
      if (projectLibraryStatus.connected) {
        const result = await checkpointProject(API, projectId, normalizedName, buildProjectSnapshot(normalizedName));
        setProjectName(normalizedName);
        setLastSavedAt(result.saved_at);
        setSaveDialogOpen(false);
        setProjectLibraryMessage(result.warning
          ?? (result.created ? `Saved ${normalizedName} to GitHub history.` : "No project changes since the last version."));
        setProjectLibraryError("");
        const [status, versions, projects] = await Promise.all([
          getProjectLibraryStatus(API),
          getProjectHistory(API, projectId),
          getLibraryProjects(API),
        ]);
        setProjectLibraryStatus(status);
        setProjectVersions(versions);
        setLoadedProjectVersionCommit(versions[0]?.commit ?? null);
        setLibraryProjects(projects);
      } else {
        const savedAt = new Date().toISOString();
        setProjectName(normalizedName);
        setLastSavedAt(savedAt);
        setSaveDialogOpen(false);
        await downloadProject(normalizedName, savedAt);
      }
      if (quickSave) announceShortcut(`Saved ${normalizedName}`);
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setSaveProjectError(message);
      if (quickSave) setError(`Quick save failed: ${message}`);
      return false;
    } finally {
      setSaveProjectBusy(false);
    }
  };

  const saveNamedProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await saveProjectWithName(saveNameDraft);
  };

  function quickSaveProject() {
    if (saveProjectBusy) {
      announceShortcut("A project save is already in progress");
      return;
    }
    if (!lastSavedAt) {
      openSaveDialog();
      return;
    }
    void saveProjectWithName(projectName, true);
  }

  const handleKeyboardShortcut = useEffectEvent((event: KeyboardEvent) => {
      if (recordingKeybind) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") {
          setRecordingKeybind(null);
          setKeybindError("");
          return;
        }
        const candidate = keybindFromKeyboardEvent(event);
        if (!candidate) return;
        if (!isSafeKeybind(candidate)) {
          setKeybindError("Use Ctrl, Alt, or Meta with a key, or choose F1–F12.");
          return;
        }
        const conflictingAction = (Object.keys(keybinds) as ShortcutAction[]).find((action) => (
          action !== recordingKeybind && keybindsEqual(candidate, keybinds[action])
        ));
        if (conflictingAction) {
          setKeybindError(`That shortcut is already assigned to ${SHORTCUT_LABELS[conflictingAction].toLowerCase()}.`);
          return;
        }
        setKeybinds((current) => ({ ...current, [recordingKeybind]: candidate }));
        setRecordingKeybind(null);
        setKeybindError("");
        announceShortcut(`${SHORTCUT_LABELS[recordingKeybind]} shortcut updated`);
        return;
      }

      if (event.repeat) return;
      if (keybindMatches(event, keybinds.quickSave)) {
        event.preventDefault();
        if (newProjectDialogOpen || openProjectDialogOpen || addObjectMenuOpen) return;
        if (saveDialogOpen) {
          if (!saveProjectBusy) saveProjectForm.current?.requestSubmit();
          return;
        }
        quickSaveProject();
        return;
      }

      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if (saveDialogOpen || newProjectDialogOpen || openProjectDialogOpen || addObjectMenuOpen) return;

      if (keybindMatches(event, keybinds.undo) || keybindMatches(event, keybinds.redo)) {
        event.preventDefault();
        restoreSceneEdit(keybindMatches(event, keybinds.undo) ? "undo" : "redo");
        return;
      }

      if (keybindMatches(event, keybinds.addObject)) {
        event.preventDefault();
        setAddObjectMenuOpen(true);
        return;
      }
      if (keybindMatches(event, keybinds.copy)) {
        event.preventDefault();
        const copiedName = copySelectedObject();
        announceShortcut(copiedName ? `Copied ${copiedName}` : "Select a scene object to copy");
        return;
      }
      if (keybindMatches(event, keybinds.paste)) {
        event.preventDefault();
        const result = pasteSceneObject();
        if (result.state === "pasted") announceShortcut(`Pasted ${result.name}`);
        else if (result.state === "locked") announceShortcut("Choose Start or End to clear prepared motion before pasting");
        else announceShortcut("Copy a scene object before pasting");
        return;
      }
      if (keybindMatches(event, keybinds.deleteObject)) {
        event.preventDefault();
        const deletedName = deleteSelectedObject();
        announceShortcut(deletedName ? `Deleted ${deletedName}` : "Select a scene object to delete");
      }
  });

  useEffect(() => {
    window.addEventListener("keydown", handleKeyboardShortcut);
    return () => window.removeEventListener("keydown", handleKeyboardShortcut);
  }, []);

  const loadProjectState = useCallback((project: FluxLabProjectState, versionCommit: string | null = null) => {
    setHistoryResetRevision((revision) => revision + 1);
    benchmarkWorkspace.current = null;
    setOpenProjectDialogOpen(false);
    setOpenProjectError("");
    setError("");
    setAddObjectMenuOpen(false);
    sceneClipboard.current = null;
    sceneClipboardPasteCount.current = 0;
    if (shortcutStatusTimer.current !== null) window.clearTimeout(shortcutStatusTimer.current);
    shortcutStatusTimer.current = null;
    setRecordingKeybind(null);
    setKeybindError("");
    setShortcutStatus("");
    setHasBenchmarkWorkspace(false);
    setProjectId(project.projectId ?? createProjectId());
    setProjectName(project.name);
    setLastSavedAt(project.savedAt ?? null);
    setMagnets(project.magnets);
    setSoftBodies(project.softBodies);
    setCadAssemblies(project.cadAssemblies);
    setMotionTargets(project.motion.targets);
    setLoadSettings(defaultLoadSettings());
    setMotionSteps(project.motion.steps);
    setMotionStarts(null);
    setMotionFrame(1);
    setMotionPlaying(false);
    setMotionFrames(null);
    setMotionProgress(0);
    setMotionEndpoint("start");
    setSensors(project.sensors);
    setPlane(project.view.plane);
    setPlaneOffset(project.view.planeOffset);
    setTranslationSnapMm(project.view.translationSnapMm);
    setRotationSnapDeg(project.view.rotationSnapDeg);
    setSelectedId(project.magnets[0]?.id ?? project.softBodies[0]?.id ?? project.cadAssemblies[0]?.bodies[0]?.id ?? project.sensors[0]?.id ?? "");
    setReferenceExample(getReferenceBenchmark(project.reference?.id)?.id ?? null);
    setProjectVersions([]);
    setLoadedProjectVersionCommit(versionCommit);
  }, []);

  useEffect(() => {
    const projectPath = new URLSearchParams(window.location.search).get("openProject");
    if (!projectPath?.startsWith("/assets/recovered-") || !projectPath.endsWith(".json")) return;

    let cancelled = false;
    const openRecoveredProject = async () => {
      try {
        const response = await fetch(projectPath, { cache: "no-store" });
        if (!response.ok) throw new Error(`Project request failed with ${response.status}`);
        const fileName = projectPath.split("/").at(-1) ?? "project.json";
        const project = parseFluxLabProjectJson(await response.text(), projectNameFromFileName(fileName));
        if (!cancelled) loadProjectState(project);
      } catch {
        if (!cancelled) setError("The recovered FluxLab project could not be opened.");
      }
    };
    void openRecoveredProject();
    return () => { cancelled = true; };
  }, [loadProjectState]);

  const importProject = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const project = parseFluxLabProjectJson(await decodeFluxLabProjectFile(file), projectNameFromFileName(file.name));
      if (window.confirm(`Open “${project.name}” from this computer? Unsaved workspace changes will be replaced.`)) {
        loadProjectState(project);
      }
    } catch {
      setOpenProjectError("That file is not a valid FluxLab project.");
      setError("That file is not a valid FluxLab project.");
    }
    event.target.value = "";
  };

  const exportCurrentProject = async () => {
    const savedAt = new Date().toISOString();
    await downloadProject(projectName, savedAt);
    setProjectLibraryMessage("Exported a compressed portable FluxLab project.");
  };

  const connectGitHubProjectLibrary = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProjectLibraryBusy(true);
    setProjectLibraryError("");
    setProjectLibraryMessage("");
    try {
      const status = await connectProjectLibrary(API, repositoryDraft, createRepositoryIfMissing);
      setProjectLibraryStatus(status);
      setRepositoryDraft(status.repository ?? repositoryDraft);
      setLibraryProjects(await getLibraryProjects(API));
      setProjectLibraryMessage(`Connected to ${status.repository}. Save project now creates Git history.`);
    } catch (cause) {
      setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setProjectLibraryBusy(false);
    }
  };

  const disconnectGitHubProjectLibrary = async () => {
    setProjectLibraryBusy(true);
    setProjectLibraryError("");
    try {
      const status = await disconnectProjectLibrary(API);
      setProjectLibraryStatus(status);
      setProjectVersions([]);
      setLoadedProjectVersionCommit(null);
      setLibraryProjects([]);
      setSettingsTab("general");
      setProjectLibraryMessage("Disconnected. The local clone and GitHub repository were left untouched.");
    } catch (cause) {
      setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setProjectLibraryBusy(false);
    }
  };

  const pushGitHubProjectLibrary = async () => {
    setProjectLibraryBusy(true);
    setProjectLibraryError("");
    try {
      const status = await pushProjectLibrary(API);
      setProjectLibraryStatus(status);
      setProjectLibraryMessage("Local project versions are synchronized with GitHub.");
    } catch (cause) {
      setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setProjectLibraryBusy(false);
    }
  };

  const syncGitHubProjectLibrary = async () => {
    setProjectLibraryBusy(true);
    setProjectLibraryError("");
    try {
      const status = await syncProjectLibrary(API);
      setProjectLibraryStatus(status);
      const [versions, projects] = await Promise.all([
        getProjectHistory(API, projectId),
        getLibraryProjects(API),
      ]);
      setProjectVersions(versions);
      setLibraryProjects(projects);
      setProjectLibraryMessage("Fetched the latest project history from GitHub.");
    } catch (cause) {
      setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setProjectLibraryBusy(false);
    }
  };

  const restoreGitHubProjectVersion = async (version: ProjectVersion) => {
    if (!window.confirm(`Restore “${version.message}” from ${new Date(version.created_at).toLocaleString()}? Unsaved workspace changes will be replaced.`)) return;
    setProjectLibraryBusy(true);
    setProjectLibraryError("");
    try {
      const latestCommit = projectVersions[0]?.commit ?? null;
      const restored = parseFluxLabProject(await restoreProjectVersion(API, projectId, version.commit), projectName);
      loadProjectState(restored, version.commit);
      setSettingsTab("history");
      setProjectLibraryMessage(version.commit === latestCommit
        ? "Restored the latest saved version."
        : "Restored the selected version. Save project to record it as a new checkpoint.");
      setProjectVersions(await getProjectHistory(API, restored.projectId ?? projectId));
    } catch (cause) {
      setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setProjectLibraryBusy(false);
    }
  };

  const openGitHubLibraryProject = async (libraryProject: LibraryProject) => {
    if (libraryProject.project_id === projectId) return;
    if (!window.confirm(`Open “${libraryProject.name}” from the GitHub project library? Unsaved workspace changes will be replaced.`)) return;
    setProjectLibraryBusy(true);
    setProjectLibraryError("");
    try {
      const [projectPayload, versions] = await Promise.all([
        openLibraryProject(API, libraryProject.project_id),
        getProjectHistory(API, libraryProject.project_id),
      ]);
      const opened = parseFluxLabProject(projectPayload, libraryProject.name);
      loadProjectState(opened, versions[0]?.commit ?? null);
      setSettingsTab("history");
      setProjectVersions(versions);
      setProjectLibraryMessage(`Opened ${opened.name} from the project library.`);
    } catch (cause) {
      setProjectLibraryError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setProjectLibraryBusy(false);
    }
  };

  const downloadBenchTemplate = () => {
    const example = [
      "steel-gap-1", "cartech-430fr",
      12, 12, 1, 0, 0, 0, 0, 0, 0,
      4, 4, 2, 0, 0, 4, 0, 0, 0, 1200,
      0, 0, -2, 0, 0, 0,
      "z", 20, 10, 0.5, 1,
    ].join(",");
    const url = URL.createObjectURL(new Blob([`${BENCH_CSV_HEADER}\n${example}\n`], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "fluxlab-soft-material-bench-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const importBenchValidation = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBenchBusy(true);
    setError("");
    try {
      const cases = groupBenchMeasurements(parseBenchCsv(await file.text()));
      const comparisons: BenchComparison[] = [];
      for (const [caseIndex, benchCase] of cases.entries()) {
        const measurement = benchCase.measurement;
        const material = getSoftMaterial(measurement.materialId);
        if (!material) throw new Error(`Case ${benchCase.caseId}: unknown material_id ${measurement.materialId}.`);
        const fixtureMagnet: Magnet = {
          id: `${benchCase.caseId}-magnet`,
          name: `${benchCase.caseId} fixture magnet`,
          shape: "cuboid",
          position: measurement.magnetPosition,
          rotation: measurement.magnetRotation,
          dimensions: measurement.magnetDimensions,
          remanence: measurement.magnetRemanenceMt,
          materialId: "custom",
          gradeId: "custom",
          remanenceBand: "average",
          temperatureC: measurement.temperatureC,
          polarity: 1,
          visible: true,
        };
        const fixturePlate = softBodyFromMaterial(material, {
          id: `${benchCase.caseId}-plate`,
          name: `${benchCase.caseId} fixture plate`,
          position: measurement.platePosition,
          rotation: measurement.plateRotation,
          dimensions: measurement.plateDimensions,
        });
        const fixtureSensor: Sensor = {
          id: `${benchCase.caseId}-probe`,
          name: `${benchCase.caseId} field probe`,
          position: measurement.sensorPosition,
          rotation: measurement.sensorRotation,
          model: "tmag5170-a1",
          hallRange: 100,
          hallRanges: [100, 100, 100],
        };
        const result = await requestSimulation({
          magnets: [fixtureMagnet],
          softBodies: [fixturePlate],
          cadBodies: [],
          sensors: [fixtureSensor],
          plane: "xy",
          planeOffset: measurement.sensorPosition[2],
          showLines: false,
          showArrows: false,
          quality: "refined",
          requestContext: {
            client_id: simulationClientId,
            sequence: caseIndex + 1,
            purpose: "validation",
            run_id: `validation-${file.name}`,
          },
          useMechanicalSensorOffsets: false,
        });
        const field = result.sensor_fields[fixtureSensor.id]?.local;
        if (!field) throw new Error(`Case ${benchCase.caseId}: solver returned no probe field.`);
        const axisIndex = measurement.axis === "x" ? 0 : measurement.axis === "y" ? 1 : 2;
        comparisons.push(compareBenchCase(benchCase, field[axisIndex]));
      }
      setBenchComparisons(comparisons);
      setBenchFileName(file.name);
    } catch (cause) {
      setError(`Bench validation failed: ${(cause as Error).message}`);
    } finally {
      setBenchBusy(false);
      event.target.value = "";
    }
  };

  const activeField = activeSensor ? simulation?.sensor_fields[activeSensor.id] : null;
  const b = activeField?.local ?? [0, 0, 0] as Vec3;
  const bMag = magnitude(b);
  const hallResult = activeSensor?.model === "tmag5170-a1"
    ? calculateTmag5170(
      b,
      normalizeTmag5170Ranges(activeSensor.hallRanges, activeSensor.hallRange),
    )
    : null;
  const analogHallResult = activeSensor?.model === "tmag5253"
    ? calculateTmag5253(b, normalizeHallRange("tmag5253", activeSensor.hallRange) as Tmag5253Range)
    : activeSensor?.model === "drv5055-a3"
      ? calculateDrv5055(
        b,
        normalizeHallRange("drv5055-a3", activeSensor.hallRange) as Drv5055Range,
        normalizeDrv5055Supply(activeSensor.supplyVoltage),
      )
      : null;
  const switchResult = activeSensor?.model === "tmag5231-a1c"
    ? calculateTmag5231(b, switchStates[activeSensor.id] ?? false)
    : null;
  const dualSwitchResult = activeSensor?.model === "tmag5133-d5d"
    ? calculateTmag5133(b, dualSwitchStates[activeSensor.id] ?? { positive: false, negative: false })
    : activeSensor?.model === "tmag5134-b5d"
      ? calculateTmag5134(b, dualSwitchStates[activeSensor.id] ?? { positive: false, negative: false })
      : null;
  const zAxisTmrResult = activeSensor?.model === "tmr2584s"
    ? calculateTmr2584(b)
    : activeSensor?.model === "ct130"
      ? calculateCt130(b)
      : null;
  const tmrResult = activeSensor?.model === "tad2141" ? calculateTad2141(b) : null;
  const tasResult = activeSensor?.model === "tas8240-baaa"
    ? calculateTas8240(b, activeField?.channel_fields?.map((channel) => channel.local))
    : null;
  const samplePosition = activeField?.sample_position ?? null;
  const activeBenchmark = getReferenceBenchmark(referenceExample);
  const benchmarkMagnet = activeBenchmark
    ? magnets.find((magnet) => magnet.id === activeBenchmark.movingMagnetId) ?? null
    : null;
  const benchmarkSample = activeBenchmark && benchmarkMagnet
    ? activeBenchmark.samples.find((sample) => Math.abs(
      benchmarkMagnet.position[activeBenchmark.movementAxis] - sample.positionMm,
    ) < 0.001) ?? null
    : null;
  const benchmarkTarget = benchmarkSample?.targetFieldMt;
  const benchmarkDifference = benchmarkTarget !== undefined && activeField
    ? activeBenchmark?.comparisonMode === "magnitude"
      ? Math.abs(Math.abs(b[2]) - Math.abs(benchmarkTarget))
      : Math.abs(b[2] - benchmarkTarget)
    : null;
  const benchmarkPublishedValue = benchmarkTarget === undefined
    ? activeBenchmark?.publishedValue ?? "—"
    : activeBenchmark?.comparisonMode === "magnitude"
      ? `about ${round(Math.abs(benchmarkTarget), 1)} mT magnitude`
      : `${activeBenchmark?.badge === "Curve" ? "about " : benchmarkTarget > 0 ? "+" : ""}${round(benchmarkTarget, 1)} mT`;
  const benchmarkFieldValue = !activeField
    ? "Calculating"
    : activeBenchmark?.fieldLabel === "FluxLab Bx / Bz"
      ? `${round(b[0], 3)} / ${round(b[2], 3)} mT`
      : `${round(b[2], 3)} mT`;
  const benchmarkOutputValue = analogHallResult
    ? `${round(analogHallResult.outputV, 3)} V`
    : hallResult
      ? `X ${hallResult.axes[0].code12} / Z ${hallResult.axes[2].code12}`
      : "—";
  const benchmarkComparisonValue = benchmarkDifference !== null && benchmarkTarget !== undefined
    ? `${round(benchmarkDifference, 3)} mT (${round(benchmarkDifference / Math.abs(benchmarkTarget) * 100, 1)}%)`
    : activeBenchmark?.badge === "Geometry"
      ? "Published geometry"
      : "Select a target point";
  const motionButtonLabel = motionPlaying
    ? "Pause"
    : motionFrames && motionFrame > 1 && motionFrame < motionSteps
      ? "Resume"
      : motionFrames && motionFrame === motionSteps
        ? "Replay"
        : motionFrames ? "Play" : "Prepare preview";
  const motionStateLabel = motionPlaying
    ? "Running"
    : motionPreparing
      ? `${Math.round(motionProgress * 100)}%`
      : motionFrames && motionFrame === motionSteps
      ? "Complete"
      : motionFrames && motionFrame > 1 ? "Paused"
        : motionFrames ? "Ready" : motionEndpoint === "end" ? "Editing end" : "Editing start";
  const motionObjectCount = magnets.length + softBodies.length + cadBodies.length + sensors.length;
  const benchValidationLabel = benchComparisons.length === 0
    ? "Bench pending"
    : benchComparisons.every((comparison) => comparison.passes) ? "Bench passed" : "Review failures";
  const savedTimeLabel = lastSavedAt
    ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(lastSavedAt))
    : null;
  const savedTimeTitle = lastSavedAt
    ? `Last saved ${new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "long" }).format(new Date(lastSavedAt))}`
    : null;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark">Φ</div>
        <div className="brand">FluxLab</div>
        <div className="tagline">Multi-magnet sensor workspace</div>
        <div className="project-title">
          <span className="project-label">Project</span>
          <strong title={projectName}>{projectName}</strong>
          {savedTimeLabel && lastSavedAt && <span className="project-saved-state has-save" title={savedTimeTitle ?? undefined}>
            <span className="saved-dot" aria-hidden="true" />
            <time dateTime={lastSavedAt}>Saved {savedTimeLabel}</time>
          </span>}
        </div>
        <div className="top-spacer" />
        <div className="status-pill"><span className="status-dot" />{busy ? "Calculating" : simulation?.engine ?? "Physics offline"}</div>
        <button className="secondary-btn new-project-button" onClick={() => setNewProjectDialogOpen(true)}>
          <span className="new-project-long">New project</span><span className="new-project-short">New</span>
        </button>
        <button className="secondary-btn" onClick={openProjectDialog}>Open</button>
        <input ref={fileInput} type="file" accept=".fluxlab,.json,application/json,application/vnd.fluxlab.project+gzip" hidden onChange={importProject} />
        <input ref={cadFileInput} type="file" accept=".step,.stp,model/step" hidden onChange={importCadFile} />
        <button className="primary-btn" onClick={openSaveDialog}>Save project</button>
        <button
          className={`icon-btn settings-toggle ${settingsOpen ? "active" : ""}`}
          aria-label={settingsOpen ? "Close settings" : "Open settings"}
          aria-pressed={settingsOpen}
          title={settingsOpen ? "Close settings" : "Open settings"}
          onClick={toggleSettings}
        ><span aria-hidden="true">⚙</span></button>
      </header>

      {openProjectDialogOpen && <div
        className="save-project-backdrop"
        onMouseDown={(event) => { if (event.target === event.currentTarget && !projectLibraryBusy) setOpenProjectDialogOpen(false); }}
      >
        <section
          className="save-project-dialog open-project-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="open-project-title"
          aria-describedby="open-project-description"
          onKeyDown={(event) => { if (event.key === "Escape" && !projectLibraryBusy) setOpenProjectDialogOpen(false); }}
        >
          <div className="open-project-dialog-head">
            <div>
              <div className="save-project-eyebrow">FluxLab projects</div>
              <h2 id="open-project-title">Open a project</h2>
            </div>
            <button
              ref={openProjectCloseButton}
              type="button"
              className="icon-btn"
              disabled={projectLibraryBusy}
              onClick={() => setOpenProjectDialogOpen(false)}
            >Close</button>
          </div>
          <p id="open-project-description">Choose a project from your connected repository or open a portable `.fluxlab` package or legacy JSON file from this computer.</p>

          <div className="open-project-sections">
            <section className="open-project-source repository-source" aria-labelledby="repository-projects-title">
              <div className="open-project-source-head">
                <div>
                  <span className="open-project-source-kicker">Versioned projects</span>
                  <h3 id="repository-projects-title">GitHub repository</h3>
                </div>
                {projectLibraryStatus.connected && <span className="connection-state connected">Connected</span>}
              </div>
              {projectLibraryStatus.connected ? <>
                <p className="open-project-source-copy">Projects saved in <strong>{projectLibraryStatus.repository}</strong>.</p>
                {projectLibraryBusy && libraryProjects.length === 0 ? <div className="open-project-loading">Loading repository projects…</div>
                  : libraryProjects.length === 0 ? <div className="open-project-empty">
                    <strong>No saved projects yet</strong>
                    <span>Save the current workspace to create the first repository project.</span>
                  </div> : <div className="open-project-library-list">
                    {libraryProjects.map((item) => {
                      const isCurrent = item.project_id === projectId;
                      return <button
                        type="button"
                        className={isCurrent ? "current" : ""}
                        key={item.project_id}
                        disabled={projectLibraryBusy || isCurrent}
                        onClick={() => void openGitHubLibraryProject(item)}
                      >
                        <span className="open-project-item-mark" aria-hidden="true">{isCurrent ? "●" : "○"}</span>
                        <span className="open-project-item-copy">
                          <strong>{item.name}</strong>
                          <small>{item.saved_at ? `Saved ${new Date(item.saved_at).toLocaleString()}` : "Saved project"}</small>
                        </span>
                        <span className="open-project-item-action">{isCurrent ? "Current" : "Open"}</span>
                      </button>;
                    })}
                  </div>}
              </> : <div className="open-project-connect">
                <div className="open-project-connect-mark" aria-hidden="true">GH</div>
                <strong>Connect your project repository</strong>
                <p>Connect GitHub to browse every FluxLab project and its version history from here.</p>
                <button type="button" className="primary-btn" onClick={showGitHubConnectionSettings}>Connect to GitHub</button>
              </div>}
              {projectLibraryError && <div className="settings-notice error" role="alert">{projectLibraryError}</div>}
            </section>

            <section className="open-project-source computer-source" aria-labelledby="computer-project-title">
              <div className="open-project-source-head">
                <div>
                  <span className="open-project-source-kicker">Portable file</span>
                  <h3 id="computer-project-title">This computer</h3>
                </div>
                <span className="open-project-json-badge">.fluxlab</span>
              </div>
              <p className="open-project-source-copy">Open a compressed .fluxlab package or a legacy JSON project. Versions 1–8 are migrated automatically.</p>
              <button
                type="button"
                className="secondary-btn open-project-file-button"
                disabled={projectLibraryBusy}
                onClick={() => {
                  setOpenProjectError("");
                  fileInput.current?.click();
                }}
              >Choose project file…</button>
              <small className="open-project-file-note">Opening a project replaces unsaved changes in the current workspace.</small>
              {openProjectError && <div className="settings-notice error" role="alert">{openProjectError}</div>}
            </section>
          </div>
        </section>
      </div>}

      {newProjectDialogOpen && <div
        className="save-project-backdrop"
        onMouseDown={(event) => { if (event.target === event.currentTarget) setNewProjectDialogOpen(false); }}
      >
        <section
          className="save-project-dialog new-project-dialog"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="new-project-title"
          aria-describedby="new-project-description"
          onKeyDown={(event) => { if (event.key === "Escape") setNewProjectDialogOpen(false); }}
        >
          <div className="save-project-eyebrow">New workspace</div>
          <h2 id="new-project-title">Start a new project?</h2>
          <p id="new-project-description">The current workspace will be replaced by FluxLab&apos;s default scene. Unsaved changes in this workspace will be discarded.</p>
          <div className="new-project-safety-note">
            Saved JSON files and GitHub version history will not be deleted or changed.
          </div>
          <div className="save-project-actions">
            <button ref={newProjectCancelButton} type="button" className="secondary-btn" onClick={() => setNewProjectDialogOpen(false)}>Cancel</button>
            <button type="button" className="new-project-confirm-button" onClick={confirmNewProject}>Create new project</button>
          </div>
        </section>
      </div>}

      {saveDialogOpen && <div
        className="save-project-backdrop"
        onMouseDown={(event) => { if (event.target === event.currentTarget) setSaveDialogOpen(false); }}
      >
        <form
          ref={saveProjectForm}
          className="save-project-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-project-title"
          onSubmit={saveNamedProject}
          onKeyDown={(event) => { if (event.key === "Escape" && !saveProjectBusy) setSaveDialogOpen(false); }}
        >
          <div className="save-project-eyebrow">FluxLab project</div>
          <h2 id="save-project-title">Name and save this project</h2>
          <p>{projectLibraryStatus.connected
            ? `This creates a version in ${projectLibraryStatus.repository} and synchronizes it to GitHub.`
            : "This downloads a compressed portable .fluxlab project. Connect GitHub in Settings to save without creating repeated downloads."}</p>
          <label htmlFor="save-project-name">Project name</label>
          <input
            ref={saveNameInput}
            id="save-project-name"
            aria-label="Project name"
            maxLength={80}
            disabled={saveProjectBusy}
            value={saveNameDraft}
            onChange={(event) => setSaveNameDraft(event.target.value)}
          />
          {saveProjectError && <div className="settings-notice error" role="alert">{saveProjectError}</div>}
          <div className="save-project-actions">
            <button type="button" className="secondary-btn" disabled={saveProjectBusy} onClick={() => setSaveDialogOpen(false)}>Cancel</button>
            <button type="submit" className="primary-btn" disabled={saveProjectBusy}>{saveProjectBusy
              ? "Saving…"
              : projectLibraryStatus.connected ? "Save version" : "Download project"}</button>
          </div>
        </form>
      </div>}

      {addObjectMenuOpen && <div
        className="save-project-backdrop"
        onMouseDown={(event) => { if (event.target === event.currentTarget) setAddObjectMenuOpen(false); }}
      >
        <section
          className="add-object-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-object-title"
          aria-describedby="add-object-description"
          onKeyDown={(event) => { if (event.key === "Escape") setAddObjectMenuOpen(false); }}
        >
          <div className="add-object-dialog-head">
            <div>
              <div className="save-project-eyebrow">Scene objects</div>
              <h2 id="add-object-title">Add an object</h2>
            </div>
            <button type="button" className="icon-btn" aria-label="Close add object menu" onClick={() => setAddObjectMenuOpen(false)}>Close</button>
          </div>
          <div className="add-object-dialog-copy">
            <p id="add-object-description">Choose the object type to place in the FluxLab scene.</p>
            <kbd>{formatKeybind(keybinds.addObject)}</kbd>
          </div>
          <div className="add-object-options">
            {ADD_OBJECT_OPTIONS.map((option, index) => <button
              ref={index === 0 ? firstAddObjectButton : undefined}
              type="button"
              className="add-object-option"
              key={option.kind}
              onClick={() => addObjectFromMenu(option.kind)}
            >
              <span className={`add-object-option-mark ${option.kind}`} aria-hidden="true">{option.mark}</span>
              <span className="add-object-option-copy">
                <strong>{option.title}</strong>
                <small>{option.description}</small>
              </span>
              <span className="add-object-option-arrow" aria-hidden="true">→</span>
            </button>)}
          </div>
          <p className="add-object-dialog-note">The new object is selected immediately so its dimensions, material, sensor model, and transforms can be edited in the inspector.</p>
        </section>
      </div>}

      {(cadImportBusy || cadImportError || cadImportDraft) && <div
        className="save-project-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !cadImportBusy) {
            setCadImportDraft(null);
            setCadImportError("");
          }
        }}
      >
        <section
          className="save-project-dialog cad-import-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cad-import-title"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !cadImportBusy) {
              setCadImportDraft(null);
              setCadImportError("");
            }
          }}
        >
          <div className="cad-import-head">
            <div>
              <div className="save-project-eyebrow">Fusion / CAD assembly</div>
              <h2 id="cad-import-title">{cadImportBusy ? "Preparing STEP assembly" : cadImportError ? "CAD import failed" : "Assign simulation roles"}</h2>
            </div>
            {!cadImportBusy && <button type="button" className="icon-btn" onClick={() => { setCadImportDraft(null); setCadImportError(""); }}>Close</button>}
          </div>

          {cadImportBusy ? <div className="cad-import-progress" role="status">
            <span className="cad-import-spinner" aria-hidden="true" />
            <strong>Reading solids and building physics meshes…</strong>
            <p>FluxLab is preserving assembly placement, triangulating display surfaces, and generating preview and refined tetrahedral meshes.</p>
          </div> : cadImportError ? <>
            <div className="settings-notice error" role="alert">{cadImportError}</div>
            <p className="hint">Export the Fusion assembly as STEP with solid bodies. STL is intentionally not accepted because it loses assembly structure and reliable material regions.</p>
            <div className="save-project-actions">
              <button type="button" className="secondary-btn" onClick={() => { setCadImportError(""); window.setTimeout(() => cadFileInput.current?.click(), 0); }}>Choose another STEP file</button>
              <button type="button" className="primary-btn" onClick={() => setCadImportError("")}>Close</button>
            </div>
          </> : cadImportDraft && <>
            <div className="cad-import-summary">
              <div><span>Assembly</span><strong>{cadImportDraft.name}</strong></div>
              <div><span>Solid bodies</span><strong>{cadImportDraft.bodies.length}</strong></div>
              <div><span>Size</span><strong>{cadImportDraft.boundsMm.dimensions.map((value) => round(value, 2)).join(" × ")} mm</strong></div>
              <div><span>Mesher</span><strong>{cadImportDraft.mesher}</strong></div>
            </div>
            <p className="cad-import-copy">Assign each closed body as a permanent magnet, a linear soft magnetic material, a structural nonmagnetic part, or ignored geometry. You can revise every assignment later in the inspector.</p>
            {cadImportDraft.warnings.length > 0 && <div className="cad-import-warnings">
              {cadImportDraft.warnings.map((warning) => <p key={warning}>{warning}</p>)}
            </div>}
            <div className="cad-import-body-list" role="region" aria-label="Imported CAD bodies" tabIndex={0}>
              {cadImportDraft.bodies.map((body) => <article className="cad-import-body" key={body.id}>
                <div className="cad-import-body-head">
                  <span className="cad-import-body-color" style={{ background: cadBodyColor(body) }} aria-hidden="true" />
                  <div>
                    <input
                      aria-label={`${body.name} name`}
                      value={body.name}
                      onChange={(event) => updateCadImportDraftBody(body.id, { name: event.target.value })}
                    />
                    <small>{round(body.volumeMm3, 2)} mm³ · {body.diagnostics.triangleCount.toLocaleString()} triangles · {body.diagnostics.closed ? "closed solid" : `${body.diagnostics.openEdgeCount} open edges`}</small>
                  </div>
                  <span className={`cad-mesh-status ${body.diagnostics.closed ? "closed" : "open"}`}>{body.diagnostics.closed ? "Ready" : "Review"}</span>
                </div>
                <div className="cad-import-material-fields">
                  <CadBodyMaterialFields body={body} nonlinearCpu={nonlinearCpuEnabled} onChange={(next) => updateCadImportDraftBody(body.id, next)} />
                </div>
              </article>)}
            </div>
            <div className="cad-import-footnote">
              <strong>Static magnetic scope</strong>
              <span>ABS, PLA, PETG, aluminum, and other nonmagnetic bodies provide visual geometry and spacing. Eddy currents, nonlinear saturation, contact, and force are not introduced by this importer.</span>
            </div>
            <div className="save-project-actions">
              <button type="button" className="secondary-btn" onClick={() => setCadImportDraft(null)}>Cancel</button>
              <button type="button" className="primary-btn" onClick={addCadImportToScene}>Add {cadImportDraft.bodies.length} {cadImportDraft.bodies.length === 1 ? "body" : "bodies"}</button>
            </div>
          </>}
        </section>
      </div>}

      <div className="workspace">
        <aside className="sidebar left">
          <section className="side-section">
            <div className="section-head"><span className="section-title">Scene objects</span><span className="hint">{magnets.length + softBodies.length + cadBodies.length + sensors.length}</span></div>
            {magnets.map((magnet) => (
              <button key={magnet.id} className={`object-card ${selectedId === magnet.id ? "selected" : ""}`} onClick={() => setSelectedId(magnet.id)}>
                <span className="object-icon">{magnet.shape === "cylinder" ? "●" : "◆"}</span>
                <span><div className="object-name">{magnet.name}</div><div className="object-meta">{getMaterial(magnet.materialId)?.shortLabel ?? "Custom"}{magnet.gradeId === "custom" ? "" : ` / ${magnet.gradeId}`} · {round(magnet.remanence, 1)} mT</div></span>
                <span className="visible-dot" style={{ opacity: magnet.visible ? 1 : .18 }} />
              </button>
            ))}
            {softBodies.map((body) => (
              <button key={body.id} className={`object-card soft-body-card ${selectedId === body.id ? "selected" : ""}`} onClick={() => setSelectedId(body.id)}>
                <span className="object-icon">▰</span>
                <span><div className="object-name">{body.name}</div><div className="object-meta">{getSoftMaterial(body.materialId)?.shortName ?? "Custom linear"} · μr {round(body.relativePermeability, 0)}</div></span>
                <span className="visible-dot soft-visible-dot" style={{ opacity: body.visible ? 1 : .18 }} />
              </button>
            ))}
            {cadBodies.map((body) => {
              const roleLabel = body.role === "permanent_magnet"
                ? `${getMaterial(body.magnet.materialId)?.shortLabel ?? "Custom magnet"} / ${body.magnet.gradeId}`
                : body.role === "soft_magnetic"
                  ? `${getSoftMaterial(body.softMaterial.materialId)?.shortName ?? "Custom soft material"} · μr ${round(body.softMaterial.relativePermeability, 0)}`
                  : body.role === "ignored"
                    ? "Ignored by renderer and solver"
                    : CAD_STRUCTURAL_MATERIALS.find((material) => material.id === body.structuralMaterialId)?.name ?? "Nonmagnetic";
              return <button key={body.id} className={`object-card cad-body-card ${selectedId === body.id ? "selected" : ""}`} onClick={() => setSelectedId(body.id)}>
                <span className="object-icon">⬡</span>
                <span><div className="object-name">{body.name}</div><div className="object-meta">CAD · {roleLabel}</div></span>
                <span className="visible-dot cad-visible-dot" style={{ opacity: body.visible && body.role !== "ignored" ? 1 : .18, background: cadBodyColor(body) }} />
              </button>;
            })}
            {sensors.map((item) => {
              const model = SENSOR_MODELS[item.model];
              return <button key={item.id} className={`object-card ${selectedId === item.id ? "selected" : ""}`} onClick={() => setSelectedId(item.id)}>
                <span className="object-icon">⊹</span>
                <span><div className="object-name">{item.name}</div><div className="object-meta">{model.technology}</div></span>
                <span className="visible-dot" />
              </button>;
            })}
          </section>

          <section className="side-section motion-panel">
            <div className="section-head">
              <span className="section-title">Motion simulation</span>
              <span className={`motion-state ${motionPlaying ? "running" : ""}`}>{motionStateLabel}</span>
            </div>
            <div className="motion-settings">
              <div className="field">
                <label>Frames / steps</label>
                <EditableNumberInput
                  ariaLabel="Motion frame count"
                  disabled={motionPreparing}
                  min={MIN_MOTION_STEPS}
                  max={MAX_MOTION_STEPS}
                  normalize={normalizeMotionSteps}
                  precision={0}
                  step={1}
                  value={motionSteps}
                  onCommit={updateMotionSteps}
                />
              </div>
              <div className="motion-frame-count"><span>Current frame</span><strong>{motionFrame} / {motionSteps}</strong></div>
            </div>
            <details className="motion-load-options">
              <summary>Force &amp; torque analysis{loadTarget ? " · "+loadTarget.name : ""}</summary>
              <fieldset disabled={motionPreparing || motionPlaying}>
                <div className="field"><label>Measure load on
                  <select aria-label="Torque target magnet" value={loadTarget?.id ?? ""} onChange={e=>configureLoad({target:e.target.value})}>
                    <option value="">Off · simulate fields only</option>
                    {loadMagnets.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label></div>
                {loadTarget && <>
                  <div className="field"><label>Torque reference
                    <select aria-label="Torque reference" value={loadSettings.reference} onChange={e=>configureLoad({reference:e.target.value as LoadSettings["reference"]})}>
                      <option value="auto">{loadHinge ? "Saved hinge axis and pivot" : "Automatic · magnet center"}</option>
                      <option value="center">Magnet center and world axis</option>
                      <option value="world">Custom world pivot and axis</option>
                    </select>
                  </label></div>
                  {loadSettings.reference === "world" && <TripleInput label="Torque pivot" unit="mm" value={loadSettings.pivot} onChange={pivot=>configureLoad({pivot})}/>}
                  {(!loadHinge || loadSettings.reference!=="auto") && <TripleInput label="World torque axis" unit="" value={loadSettings.axis} onChange={axis=>configureLoad({axis})}/>}
                  <label><input type="checkbox" checked={loadSettings.isolate} onChange={e=>configureLoad({isolate:e.target.checked})}/> Move only this magnet{loadHinge ? " and its saved hinge group" : ""}</label>
                  <p className="hint">Other magnets still contribute. Prepare preview or refine all frames to measure. Positive axis torque follows the right-hand rule.</p>
                  {!nonlinearCpuEnabled && (softBodies.some(b=>b.visible) || cadBodies.some(b=>b.visible && b.role==="soft_magnetic")) &&
                    <p className="hint">Steel torque requires the CPU FEM simulator (start-cpu-simulator.ps1), not the linear viewport.</p>}
                </>}
              </fieldset>
            </details>
            <input
              className="motion-scrubber"
              aria-label="Motion frame"
              type="range"
              min="1"
              max={motionSteps}
              step="1"
              value={motionFrame}
              disabled={!motionFrames || motionPreparing}
              onChange={(event) => showMotionFrame(Number(event.target.value))}
            />
            {motionPreparing && <div className="motion-progress"><i style={{ width: `${motionProgress * 100}%` }} /></div>}
            {motionError && <p role="alert" className="hint">{motionError}</p>}
            <div className="motion-actions">
              <button className="primary-btn" disabled={motionObjectCount === 0} onClick={motionPreparing ? cancelMotionPreparation : toggleMotionSimulation}>{motionPreparing ? "Cancel" : motionButtonLabel}</button>
              <button className="secondary-btn" disabled={!motionFrames || motionPreparing} onClick={resetMotionSimulation}>Reset</button>
            </div>
            <button className="secondary-btn refine-motion-btn" disabled={motionPreparing || motionObjectCount === 0} onClick={() => void precomputeMotionSimulation("refined")}>Refine all frames</button>
            <div className="motion-step-actions">
              <button className="secondary-btn" disabled={!motionFrames || motionFrame <= 1} onClick={() => showMotionFrame(motionFrame - 1)}>Previous frame</button>
              <button className="secondary-btn" disabled={!motionFrames || motionFrame >= motionSteps} onClick={() => showMotionFrame(motionFrame + 1)}>Next frame</button>
            </div>
            {loadRows.length>0 && <MotionLoadResults rows={loadRows} frame={motionFrame} onFrame={showMotionFrame}/>}
            <p className="hint">Prepared frames follow prescribed motion. Magnetic loads do not drive playback, simulate contact, or predict a snap-back time.</p>
          </section>

          <section className="side-section benchmark-library">
            <label className="section-title" htmlFor="benchmark-loader">Reference benchmarks</label>
            <select
              id="benchmark-loader"
              className="reference-loader"
              aria-label="Load reference benchmark"
              value=""
              onChange={(event) => loadReferenceBenchmark(event.target.value)}
            >
              <option value="">Load a benchmark...</option>
              {REFERENCE_BENCHMARKS.map((benchmark) => (
                <option key={benchmark.id} value={benchmark.id}>{benchmark.optionLabel}</option>
              ))}
            </select>
            {activeBenchmark && <button className="secondary-btn remove-benchmark-btn" onClick={removeReferenceBenchmark}>
              {hasBenchmarkWorkspace ? "Remove benchmark and restore workspace" : "Remove benchmark"}
            </button>}
            <p className="hint">Load a reproducible published setup. Curve-read, geometry-only, and fitted comparisons are labeled separately.</p>
          </section>

          <section className="side-section bench-validation">
            <div className="section-head"><span className="section-title">Physical validation</span><span className={`reference-badge ${benchComparisons.length > 0 && benchComparisons.every((comparison) => comparison.passes) ? "direct" : "geometry"}`}>{benchValidationLabel}</span></div>
            <p className="hint">Import repeated Hall-probe measurements. FluxLab rebuilds each fixture case at refined quality and applies the 10% or stated-uncertainty acceptance rule.</p>
            <input ref={validationInput} type="file" accept=".csv,text/csv" hidden onChange={importBenchValidation} />
            <div className="bench-actions">
              <button className="secondary-btn" onClick={downloadBenchTemplate}>CSV template</button>
              <button className="primary-btn" disabled={benchBusy} onClick={() => validationInput.current?.click()}>{benchBusy ? "Comparing…" : "Import results"}</button>
            </div>
            {benchComparisons.length > 0 && <div className="bench-report">
              <div className="object-meta">{benchFileName} · {benchComparisons.filter((comparison) => comparison.passes).length}/{benchComparisons.length} cases pass</div>
              <BenchComparisonPlot comparisons={benchComparisons} />
              {benchComparisons.map((comparison) => <div className="bench-result" key={comparison.caseId}>
                <div><b>{comparison.caseId}</b><span className={comparison.passes ? "pass" : "fail"}>{comparison.passes ? "Pass" : "Review"}</span></div>
                <small>Measured {round(comparison.measuredMeanMt, 3)} mT · Simulated {round(comparison.simulatedMt, 3)} mT</small>
                <small>Error {round(comparison.absoluteErrorMt, 3)} mT · {Number.isFinite(comparison.percentError) ? `${round(comparison.percentError, 1)}%` : "n/a"} · n={comparison.replicates}</small>
                <small>Direction {comparison.directionMatches ? "agrees" : "does not agree"} · tolerance {round(comparison.toleranceMt, 3)} mT</small>
              </div>)}
            </div>}
          </section>

          {activeBenchmark && benchmarkMagnet && (
            <section className="side-section reference-card">
              <div className="reference-title-row">
                <div className="section-title">Active benchmark</div>
                <span className={`reference-badge ${activeBenchmark.badge.toLowerCase()}`}>{activeBenchmark.badge}</span>
              </div>
              <div className="object-name">{activeBenchmark.title}</div>
              <p className="hint">{activeBenchmark.description}</p>
              <div className="reference-metrics">
                <span>{activeBenchmark.publishedLabel}</span><b>{benchmarkPublishedValue}</b>
                <span>{activeBenchmark.fieldLabel}</span><b>{benchmarkFieldValue}</b>
                <span>{activeBenchmark.outputLabel}</span><b>{benchmarkOutputValue}</b>
                <span>{activeBenchmark.comparisonLabel}</span><b>{benchmarkComparisonValue}</b>
              </div>
              <div className="reference-sweep" aria-label="Reference magnet sweep positions">
                {activeBenchmark.samples.map((sample) => (
                  <button
                    key={`${sample.label}-${sample.positionMm}`}
                    className={Math.abs(benchmarkMagnet.position[activeBenchmark.movementAxis] - sample.positionMm) < 0.001 ? "primary-btn" : "secondary-btn"}
                    onClick={() => setReferenceSweepPosition(sample)}
                  >{sample.label}</button>
                ))}
              </div>
              <p className="reference-note">{activeBenchmark.note}</p>
              <a className="datasheet-link" href={activeBenchmark.source} target="_blank" rel="noreferrer">{activeBenchmark.sourceLabel} ↗</a>
            </section>
          )}

          <section className="side-section">
            <div className="section-head"><span className="section-title">Material solver</span><span className={`material-quality ${simulation?.material_solver.quality ?? materialQuality}`}>{simulation?.material_solver.quality ?? materialQuality}</span></div>
            {!softBodies.some((body) => body.visible) && !cadBodies.some((body) => body.visible && body.role === "soft_magnetic") ? (
              <p className="hint">Add a soft plate or assign an imported CAD body as soft magnetic to enable {nonlinearCpuEnabled ? "the CPU finite-element material solver" : "the linear material-response solver"}.</p>
            ) : (
              <>
                {nonlinearCpuEnabled && (busy || motionPreparing) && <p className="hint" role="status">{cpuSolveProgress?.iteration != null ? `CPU steel solve · Newton step ${cpuSolveProgress.iteration}${cpuSolveProgress.residual != null ? ` · residual ${cpuSolveProgress.residual.toExponential(2)}` : ""}` : "Preparing CPU steel solve…"} The last successful field remains visible.</p>}
                <div className="mechanical-grid">
                  <span>Mesh cells</span><b>{simulation?.material_solver.cell_count ?? "—"}</b>
                  <span>Last solve</span><b>{simulation ? `${round(simulation.material_solver.solve_ms, 1)} ms` : "—"}</b>
                  <span>Material cache</span><b>{simulation?.material_solver.cache_hit ? "Reused" : "Fresh"}</b>
                  <span>Validation</span><b>{benchValidationLabel}</b>
                </div>
                <button className="secondary-btn refine-current-btn" disabled={busy || motionPreparing} onClick={() => void refineCurrentScene()}>Refine current frame</button>
                {simulation?.material_solver.warnings.map((warning) => <div className="material-warning" key={warning}>{warning}</div>)}
              </>
            )}
          </section>

          <section className="side-section">
            <div className="section-title" style={{ marginBottom: 8 }}>Model boundary</div>
            <p className="hint">{nonlinearCpuEnabled ? "Permanent magnets retain fixed polarization. CPU FEM evaluates AISI 1008 using its sourced nonlinear B–H approximation; other material snapshots remain linear with saturation warnings. Hysteresis, irreversible demagnetization, eddy currents, heating, and mechanical contact dynamics are not modeled. Numerical checks are not physical bench validation." : "Permanent magnets retain fixed polarization. Motion analysis can measure magnet-to-magnet force and torque. The linear steel preview diagnoses saturation but does not solve it; steel torque requires the CPU FEM simulator. No hysteresis, irreversible demagnetization, or contact dynamics."}</p>
          </section>
        </aside>

        <section className="center">
          <div className="viewport">
            <div className="canvas-wrap">
              <MagneticScene magnets={sceneMagnets} softBodies={sceneSoftBodies} cadBodies={sceneCadBodies} sensors={sceneSensors} simulation={simulation} selectedId={selectedId} onSelect={setSelectedId} onMagnetMove={(id, position) => updateViewportMagnetTransform(id, { position })} onMagnetRotate={(id, rotation) => updateViewportMagnetTransform(id, { rotation })} onSoftBodyMove={(id, position) => updateViewportSoftBodyTransform(id, { position })} onSoftBodyRotate={(id, rotation) => updateViewportSoftBodyTransform(id, { rotation })} onCadBodyMove={(id, position) => updateViewportCadBodyTransform(id, { position })} onCadBodyRotate={(id, rotation) => updateViewportCadBodyTransform(id, { rotation })} onSensorMove={(id, position) => updateViewportSensorTransform(id, { position })} onSensorRotate={(id, rotation) => updateViewportSensorTransform(id, { rotation })} onDraggingChange={setTransformDragging} transformMode={transformMode} transformLocked={transformEditingLocked} translationSnapMm={translationSnapMm} rotationSnapDeg={rotationSnapDeg} showArrows={showArrows} showLines={showLines} fieldLinesStale={fieldLinesStale} showMeshDebug={showMeshDebug} showSensitiveAxes={showSensitiveAxes} theme={theme} />
            </div>
            <div className="view-toolbar">
              <button disabled={transformEditingLocked} className={transformMode === "translate" ? "primary-btn" : "icon-btn"} onClick={() => setTransformMode("translate")}>Move</button>
              <button disabled={transformEditingLocked} className={transformMode === "rotate" ? "primary-btn" : "icon-btn"} onClick={() => setTransformMode("rotate")}>Rotate</button>
              {motionFrames && <span className="motion-viewport-frame">Frame {motionFrame} / {motionSteps}</span>}
            </div>
            <div className="endpoint-viewport-settings">
              <div className="endpoint-toolbar" role="group" aria-label="Motion transform view">
                <span className="snap-label">Motion pose</span>
                <div className="endpoint-toggle">
                  <button className={motionEndpoint === "start" && !motionFrames ? "active" : ""} aria-pressed={motionEndpoint === "start" && !motionFrames} disabled={motionPreparing} onClick={() => showMotionEndpoint("start")}>Start</button>
                  <button className={motionEndpoint === "end" && !motionFrames ? "active" : ""} aria-pressed={motionEndpoint === "end" && !motionFrames} disabled={motionPreparing} onClick={() => showMotionEndpoint("end")}>End</button>
                </div>
              </div>
            </div>
            {shortcutStatus && <div className="shortcut-toast" role="status" aria-live="polite">{shortcutStatus}</div>}
            {fieldLinesStale && <div className="field-lines-updating" role="status">Field lines update on release</div>}
            {error && <div className="error-banner">{error}</div>}
            <div className="legend">
              <span className="legend-item"><i className="swatch" style={{ background: "var(--north)" }} /> North face</span>
              <span className="legend-item"><i className="swatch" style={{ background: "var(--south)" }} /> South face</span>
              <span className="legend-item"><i className="swatch" style={{ background: "#7f8986" }} /> Soft magnetic body</span>
              <span className="legend-item"><i className="swatch" style={{ background: "var(--amber)" }} /> Combined field line</span>
            </div>
          </div>

          <div className="results">
            <div className="readout-panel">
              <div className="section-head"><span className="section-title">Field at sensor · local axes</span><span className="hint">mT</span></div>
              <div className="readouts">
                {(["Bx", "By", "Bz"] as const).map((label, i) => <div className="readout" key={label}><div className="readout-label">{label}</div><div className="readout-value">{activeSensor ? round(b[i], 3) : "—"}</div></div>)}
                <div className="readout"><div className="readout-label">|B|</div><div className="readout-value">{activeSensor ? round(bMag, 3) : "—"}</div></div>
              </div>
              <div className="sample-note">
                <span>{activeField?.channel_fields && activeField.channel_fields.length > 1 ? "Mean sensing center" : "Sensing center"}</span>
                <strong>{samplePosition ? samplePosition.map((value) => round(value, 3)).join(", ") : "—"} mm</strong>
              </div>
              <p className="hint">{activeField?.channel_fields && activeField.channel_fields.length > 1
                ? `Magpylib samples all ${activeField.channel_fields.length} physical sensing sites; this panel shows their package-level mean in local X/Y/Z axes.`
                : "The field is sampled at the datasheet sensing center, then rotated into the package’s local X/Y/Z axes."}</p>
            </div>
            <div className="sensor-output">
              <div className="section-head"><span className="section-title">Sensor output</span><span className="hint">{activeSensor ? `${activeSensor.name} · ${sensorModel.name}` : "Add a sensor to measure"}</span></div>
              {!activeSensor && <div className="empty-output">Add or select a sensor probe to calculate its output.</div>}
              {hallResult && (
                <div className="output-layout">
                  <div>
                    <div className="output-summary"><strong>{round(hallResult.angleCodeQuarterDeg / 4, 2)}°</strong><span>XY CORDIC · 0.25°/code · code {hallResult.angleCodeQuarterDeg}</span></div>
                    <div className="digital-table">
                      {hallResult.axes.map((axis, index) => <div className={axis.saturated ? "digital-row warning" : "digital-row"} key={index}>
                        <b>{["X", "Y", "Z"][index]}</b><span>{round(axis.fieldMt, 3)} mT</span><span>{axis.code12}</span><code>{axis.hex}</code>
                      </div>)}
                    </div>
                    <div className="model-foot">Fast 12-bit mode · {hallResult.axes.map((axis, index) => `${["X", "Y", "Z"][index]} ${round(axis.lsbUt, 2)}`).join(" / ")} µT/code · signed two’s complement</div>
                  </div>
                  <HallTransferChart result={hallResult} />
                </div>
              )}
              {analogHallResult && activeSensor && (
                <div className="output-layout">
                  <div>
                    <div className="output-summary"><strong>{round(analogHallResult.outputV, 3)} V</strong><span>{round(analogHallResult.outputRatio * 100, 2)}% of {round(analogHallResult.supplyV, 1)} V supply</span></div>
                    <div className={`operating-badge ${analogHallResult.saturated ? "outside" : "normal"}`}>{analogHallResult.saturated ? `Beyond ±${analogHallResult.rangeMt} mT model range` : `Within ±${analogHallResult.rangeMt} mT range`}</div>
                    <div className="metric-pairs">
                      <span>Bz <b>{round(analogHallResult.fieldMt, 3)} mT</b></span>
                      <span>VQ <b>{round(analogHallResult.quiescentV, 3)} V</b></span>
                      <span>Sensitivity <b>{round(analogHallResult.sensitivityMvPerMt, 1)} mV/mT</b></span>
                      <span>Ideal VOUT <b>{round(analogHallResult.idealOutputV, 3)} V</b></span>
                    </div>
                    <div className="model-foot">Local Z-axis response · {analogHallResult.bandwidthLabel} · Bx and By do not affect this ideal transfer.</div>
                  </div>
                  <AnalogHallTransferChart result={analogHallResult} name={sensorModel.name} />
                </div>
              )}
              {switchResult && (
                <div className="output-layout">
                  <div>
                    <div className="output-summary"><strong>{switchResult.active ? "ACTIVE" : "RELEASED"}</strong><span>Push-pull output {round(switchResult.outputV, 2)} V · active low</span></div>
                    <div className={`operating-badge ${switchResult.active ? "normal" : "magnet-loss"}`}>{switchResult.transitionLabel}</div>
                    <div className="metric-pairs">
                      <span>Bz <b>{round(switchResult.fieldMt, 3)} mT</b></span>
                      <span>|Bz| <b>{round(switchResult.magnitudeMt, 3)} mT</b></span>
                      <span>BOP typ. <b>{round(switchResult.operateMt, 1)} mT</b></span>
                      <span>BRP typ. <b>{round(switchResult.releaseMt, 1)} mT</b></span>
                    </div>
                    <div className="model-foot">10 Hz A1C option · {round(switchResult.supplyCurrentUa, 1)} µA typical at 3 V · omnipolar local Z sensing.</div>
                  </div>
                  <HallSwitchChart result={switchResult} />
                </div>
              )}
              {dualSwitchResult && (
                <div className="output-layout">
                  <div>
                    <div className="output-summary">
                      <strong>{dualSwitchResult.positive.logicLevel} / {dualSwitchResult.negative.logicLevel}</strong>
                      <span>OUT1 +Bx / OUT2 −Bx · active low</span>
                    </div>
                    <div className={`operating-badge ${dualSwitchResult.positive.active || dualSwitchResult.negative.active ? "normal" : "magnet-loss"}`}>
                      {dualSwitchResult.positive.active ? "+Bx channel operated" : dualSwitchResult.negative.active ? "−Bx channel operated" : "Both polarity channels released"}
                    </div>
                    <div className="digital-table">
                      {[dualSwitchResult.positive, dualSwitchResult.negative].map((channel, index) => <div className="digital-row" key={channel.direction}>
                        <b>OUT{index + 1}</b><span>{channel.direction}</span><span>{channel.active ? "ACTIVE" : "RELEASED"}</span><code>{channel.logicLevel}</code>
                      </div>)}
                    </div>
                    <div className="metric-pairs" style={{ marginTop: 7 }}>
                      <span>Bx <b>{round(dualSwitchResult.fieldMt, 3)} mT</b></span>
                      <span>BOP typ. <b>{round(dualSwitchResult.operateMt, 1)} mT</b></span>
                      <span>BRP typ. <b>{round(dualSwitchResult.releaseMt, 1)} mT</b></span>
                      <span>Hysteresis <b>{round(dualSwitchResult.hysteresisMt, 1)} mT</b></span>
                    </div>
                    <div className="model-foot">{dualSwitchResult.sampleRateHz} Hz option · {round(dualSwitchResult.supplyCurrentUa, 1)} µA typical · only local Bx drives these ideal stateful outputs.</div>
                  </div>
                  <DualHallSwitchChart result={dualSwitchResult} name={sensorModel.name} />
                </div>
              )}
              {zAxisTmrResult && (
                <div className="output-layout">
                  <div>
                    <div className="output-summary">
                      <strong>{round(zAxisTmrResult.normalizedOutputMvPerV, 3)} mV/V</strong>
                      <span>{round(zAxisTmrResult.differentialOutputMv, 3)} mV differential at the 1 V reference supply</span>
                    </div>
                    <div className={`operating-badge ${zAxisTmrResult.fieldState === "linear" ? "normal" : zAxisTmrResult.fieldState === "outside-linear" ? "extended" : zAxisTmrResult.fieldState === "absolute-max" ? "absolute-max" : "outside"}`}>
                      {zAxisTmrResult.fieldLabel}
                    </div>
                    <div className="metric-pairs">
                      <span>Bz <b>{round(zAxisTmrResult.fieldMt, 3)} mT</b></span>
                      <span>Transfer Bz <b>{round(zAxisTmrResult.modeledFieldMt, 3)} mT</b></span>
                      <span>Sensitivity <b>{round(zAxisTmrResult.sensitivityMvPerVPerMt, 2)} mV/V/mT</b></span>
                      <span>Linear range <b>±{round(zAxisTmrResult.linearRangeMt, 0)} mT</b></span>
                    </div>
                    <div className="model-foot">
                      Local Z-axis differential bridge · hysteresis {zAxisTmrResult.hysteresisLabel}{zAxisTmrResult.nonlinearityPctFs === null ? "" : ` · ${zAxisTmrResult.nonlinearityPctFs}% FS typical nonlinearity`}.
                    </div>
                    {zAxisTmrResult.outputClipped && <div className="vertical-warning">The ideal output is clipped at the published model boundary; FluxLab does not extrapolate the bridge transfer beyond it.</div>}
                  </div>
                  <ZAxisTmrTransferChart result={zAxisTmrResult} name={sensorModel.name} />
                </div>
              )}
              {tmrResult && (
                <div className="output-layout">
                  <div>
                    <div className="output-summary"><strong>{tmrResult.angleValid ? `${round(tmrResult.quantizedAngleDeg, 3)}°` : "—"}</strong><span>{tmrResult.angleValid ? `12-bit encoder · code ${tmrResult.encoderCode}` : "Angle output not qualified"}</span></div>
                    <div className={`operating-badge ${tmrResult.fieldState}`}>{tmrResult.fieldLabel}</div>
                    <div className="metric-pairs">
                      <span>Bxy <b>{round(tmrResult.inPlaneMt, 3)} mT</b></span>
                      <span>Bz <b>{round(tmrResult.verticalMt, 3)} mT</b></span>
                      <span>cos X <b>{round(tmrResult.cosBridge, 4)}</b></span>
                      <span>sin Y <b>{round(tmrResult.sinBridge, 4)}</b></span>
                    </div>
                    <div className="model-foot">{tmrResult.accuracyDeg ? `Datasheet angle limit: ±${tmrResult.accuracyDeg}°` : "No angle accuracy specified in this field region"}</div>
                    {!tmrResult.verticalQualified && <div className="vertical-warning">Bz is nonzero; TDK’s field-range table assumes Bz = 0 mT.</div>}
                  </div>
                  <TmrWaveformChart result={tmrResult} name={sensorModel.name} />
                </div>
              )}
              {tasResult && (
                <div className="output-layout">
                  <div>
                    <div className="output-summary"><strong>{tasResult.angleValid ? `${round(tasResult.angleDeg, 3)}°` : "—"}</strong><span>{tasResult.angleValid ? "Mean two-site analog angle" : "Angle output not qualified"}</span></div>
                    <div className={`operating-badge ${tasResult.fieldState}`}>{tasResult.fieldLabel}</div>
                    <div className="metric-pairs">
                      <span>Bxy <b>{round(tasResult.inPlaneMt, 3)} mT</b></span>
                      <span>Bz <b>{round(tasResult.verticalMt, 3)} mT</b></span>
                      <span>Output <b>{round(tasResult.outputVpP, 1)} Vp-p</b></span>
                      <span>Sensing sites <b>{activeField?.channel_fields?.length ?? 1}</b></span>
                    </div>
                    <div className="digital-table">
                      {tasResult.channels.map((channel) => <div className="digital-row" key={channel.bridge}>
                        <b>BR{channel.bridge}</b><span>site {channel.site}</span><span>{channel.signal.toUpperCase()}</span><code>{round(channel.outputV, 3)} V</code>
                      </div>)}
                    </div>
                    <div className="model-foot">Datasheet angle error: ±{tasResult.accuracyDeg ?? "—"}° over temperature; ±{tasResult.typicalAccuracyDeg ?? "—"}° typical at 25 °C.</div>
                    {!tasResult.verticalQualified && <div className="vertical-warning">Bz is nonzero; TDK’s field-range table assumes an in-plane field.</div>}
                  </div>
                  <TmrWaveformChart result={tasResult} name={sensorModel.name} />
                </div>
              )}
            </div>
          </div>
        </section>

        <aside className={`sidebar right ${settingsOpen ? "settings-sidebar" : ""}`}>
          {settingsOpen ? (
            <>
              <section className="side-section settings-intro">
                <div className="section-head">
                  <span className="section-title">Settings</span>
                  <button className="icon-btn" onClick={closeSettings}>Close settings</button>
                </div>
                <h2>FluxLab settings</h2>
                <p className="hint">Configure the interface, viewport, keyboard shortcuts, and GitHub-backed project history.</p>
                <div className="settings-tabs" role="tablist" aria-label="FluxLab settings sections">
                  <button role="tab" aria-selected={settingsTab === "general"} className={settingsTab === "general" ? "active" : ""} onClick={() => chooseSettingsTab("general")}>General</button>
                  <button role="tab" aria-selected={settingsTab === "viewport"} className={settingsTab === "viewport" ? "active" : ""} onClick={() => chooseSettingsTab("viewport")}>Viewport</button>
                  <button role="tab" aria-selected={settingsTab === "keybinds"} className={settingsTab === "keybinds" ? "active" : ""} onClick={() => chooseSettingsTab("keybinds")}>Keybinds</button>
                  <button role="tab" aria-selected={settingsTab === "history"} className={settingsTab === "history" ? "active" : ""} onClick={() => chooseSettingsTab("history")}>Version history</button>
                </div>
              </section>
              {settingsTab === "general" ? <>
                <section className="side-section theme-settings-section">
                  <div className="section-head">
                    <span className="section-title">Themes</span>
                    <span className="settings-section-tag">Appearance</span>
                  </div>
                  <p className="hint">Choose the FluxLab appearance for this browser. Theme selection is separate from project files.</p>
                  <div className="theme-options" role="group" aria-label="FluxLab theme">
                    {(["light", "dark"] as const).map((option) => <button
                      type="button"
                      className={`theme-option ${theme === option ? "active" : ""}`}
                      aria-pressed={theme === option}
                      key={option}
                      onClick={() => chooseTheme(option)}
                    >
                      <span className={`theme-preview ${option}`} aria-hidden="true">
                        <i className="theme-preview-sidebar" />
                        <i className="theme-preview-canvas" />
                        <i className="theme-preview-panel" />
                      </span>
                      <span className="theme-option-copy">
                        <strong>{option === "light" ? "Light" : "Dark"}</strong>
                        <small>{option === "light" ? "Default" : "Low-light interface"}</small>
                      </span>
                      <span className="theme-option-check" aria-hidden="true">{theme === option ? "✓" : ""}</span>
                    </button>)}
                  </div>
                </section>
                <section className="side-section">
                  <div className="section-head">
                    <span className="section-title">GitHub project library</span>
                    <span className={`connection-state ${projectLibraryStatus.connected ? "connected" : ""}`}>{projectLibraryStatus.connected ? "Connected" : "Not connected"}</span>
                  </div>
                  {projectLibraryStatus.connected ? <div className="github-connection-card">
                    <div className="github-repository-row">
                      <span className="github-mark" aria-hidden="true">GH</span>
                      <div>
                        <a href={projectLibraryStatus.repository_url ?? undefined} target="_blank" rel="noreferrer">{projectLibraryStatus.repository}</a>
                        <p>{projectLibraryStatus.github_login ? `Signed in as ${projectLibraryStatus.github_login}` : "GitHub CLI connected"} · {projectLibraryStatus.branch}</p>
                      </div>
                    </div>
                    <div className="sync-summary">
                      <span><b>{projectLibraryStatus.ahead}</b> to push</span>
                      <span><b>{projectLibraryStatus.behind}</b> behind</span>
                    </div>
                    <p className="hint">Save project creates a deduplicated Git commit for this project and attempts to push it. Every FluxLab project is stored in this one repository.</p>
                    <div className="settings-action-row">
                      <button className="primary-btn" disabled={projectLibraryBusy || projectLibraryStatus.ahead === 0} onClick={pushGitHubProjectLibrary}>Push now</button>
                      <button className="secondary-btn" disabled={projectLibraryBusy} onClick={syncGitHubProjectLibrary}>Sync</button>
                      <button className="secondary-btn" disabled={projectLibraryBusy} onClick={exportCurrentProject}>Export .fluxlab</button>
                    </div>
                    <button className="settings-text-button danger-btn" disabled={projectLibraryBusy} onClick={disconnectGitHubProjectLibrary}>Disconnect GitHub</button>
                  </div> : <form className="github-connect-form" onSubmit={connectGitHubProjectLibrary}>
                    <p className="hint">Connect one private GitHub repository that will contain every FluxLab project. FluxLab uses the account already signed into GitHub CLI; credentials never enter the browser.</p>
                    <div className="field">
                      <label htmlFor="github-repository">Repository</label>
                      <input id="github-repository" aria-label="GitHub repository" placeholder="owner/FluxLab-Projects" value={repositoryDraft} onChange={(event) => setRepositoryDraft(event.target.value)} disabled={projectLibraryBusy} />
                    </div>
                    <label className="settings-check-row">
                      <input type="checkbox" checked={createRepositoryIfMissing} onChange={(event) => setCreateRepositoryIfMissing(event.target.checked)} disabled={projectLibraryBusy} />
                      <span>Create it as a private repository if it does not exist</span>
                    </label>
                    <button className="primary-btn connect-github-button" type="submit" disabled={projectLibraryBusy || repositoryDraft.trim().length < 3}>{projectLibraryBusy ? "Connecting…" : "Connect to GitHub"}</button>
                    {!projectLibraryStatus.authenticated && <p className="hint">GitHub CLI is not signed in. Run <code>gh auth login</code> on this desktop before connecting.</p>}
                  </form>}
                  {projectLibraryError && <div className="settings-notice error" role="alert">{projectLibraryError}</div>}
                  {projectLibraryMessage && <div className="settings-notice success" role="status">{projectLibraryMessage}</div>}
                </section>
                <section className="side-section">
                  <div className="section-title" style={{ marginBottom: 8 }}>Storage behavior</div>
                  <p className="hint">The repository clone lives in FluxLab’s private application folder. Disconnecting does not delete the local clone or the GitHub repository. Calculated motion-frame caches are never committed.</p>
                </section>
              </> : settingsTab === "viewport" ? <div className="viewport-settings-panel" role="tabpanel">
                <section className="side-section viewport-settings-section">
                  <div className="section-head">
                    <span className="section-title">Viewport settings</span>
                    <span className="settings-section-tag">Movement</span>
                  </div>
                  <p className="hint">Control how scene objects move when you drag the red, green, or blue viewport gizmos.</p>
                  <div className="viewport-setting-card">
                    <div className="viewport-setting-copy">
                      <strong>Move step</strong>
                      <p>Positions snap to this increment along every axis. Smaller values allow finer placement.</p>
                    </div>
                    <div className="field viewport-step-field">
                      <label>Translation increment</label>
                      <div className="field-unit">
                        <EditableNumberInput
                          ariaLabel="Move drag increment"
                          disabled={transformEditingLocked}
                          min={0.01}
                          max={100}
                          normalize={normalizeTranslationSnapMm}
                          precision={2}
                          step={0.1}
                          value={translationSnapMm}
                          onCommit={setTranslationSnapMm}
                        />
                        <span>mm</span>
                      </div>
                    </div>
                  </div>
                  <div className="viewport-setting-card">
                    <div className="viewport-setting-copy">
                      <strong>Rotate step</strong>
                      <p>Rotations snap to this angular increment around every gizmo axis.</p>
                    </div>
                    <div className="field viewport-step-field">
                      <label>Rotation increment</label>
                      <div className="field-unit">
                        <EditableNumberInput
                          ariaLabel="Rotate drag increment"
                          disabled={transformEditingLocked}
                          min={0.1}
                          max={180}
                          normalize={normalizeRotationSnapDeg}
                          precision={1}
                          step={1}
                          value={rotationSnapDeg}
                          onCommit={setRotationSnapDeg}
                        />
                        <span>°</span>
                      </div>
                    </div>
                  </div>
                  {transformEditingLocked && <p className="hint viewport-setting-lock-note">Finish preparing or playing the motion simulation before changing transform steps.</p>}
                  <p className="hint viewport-setting-persistence">Move and Rotate step values are saved with the current FluxLab project.</p>
                </section>

                <section className="side-section viewport-visualization-section">
                  <div className="section-head">
                    <span className="section-title">Visualization</span>
                    <span className="settings-section-tag">Field display</span>
                  </div>
                  <p className="hint">Choose which calculated field guides and sensor-orientation guides appear in the 3D scene.</p>
                  <div className="viewport-visualization-options">
                    <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}>
                      <input type="checkbox" checked={showLines} onChange={(event) => { invalidateMotionRun(); setShowLines(event.target.checked); }} />
                      <span><div className="object-name">Field lines</div><div className="object-meta">Trace the combined vector field</div></span>
                    </label>
                    <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}>
                      <input type="checkbox" checked={liveFieldLinesWhileDragging} onChange={(event) => setLiveFieldLinesWhileDragging(event.target.checked)} />
                      <span><div className="object-name">Live field lines while dragging</div><div className="object-meta">Off is faster: keep the previous lines faintly visible, then update exactly on release</div></span>
                    </label>
                    <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}>
                      <input type="checkbox" checked={showArrows} onChange={(event) => setShowArrows(event.target.checked)} />
                      <span><div className="object-name">Vector plane</div><div className="object-meta">Direction and relative strength</div></span>
                    </label>
                    <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}>
                      <input type="checkbox" checked={showSensitiveAxes} onChange={(event) => setShowSensitiveAxes(event.target.checked)} />
                      <span><div className="object-name">Sensor sensitive axes</div><div className="object-meta">Two-ended local axes at each sensing site Â· X red, Y green, Z blue</div></span>
                    </label>
                    {softBodies.length > 0 && <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}>
                      <input type="checkbox" checked={showMeshDebug} onChange={(event) => setShowMeshDebug(event.target.checked)} />
                      <span><div className="object-name">Debug material mesh</div><div className="object-meta">Show the solved cuboid cell boundaries</div></span>
                    </label>}
                  </div>
                  <div className="field-row viewport-plane-fields">
                    <div className="field"><label>Plane</label><select value={plane} onChange={(event) => { invalidateMotionRun(); setPlane(event.target.value as typeof plane); }}><option value="xy">XY</option><option value="xz">XZ</option><option value="yz">YZ</option></select></div>
                    <div className="field" style={{ gridColumn: "span 2" }}><label>Offset (mm)</label><input type="number" step=".5" value={planeOffset} onChange={(event) => { invalidateMotionRun(); setPlaneOffset(Number(event.target.value)); }} /></div>
                  </div>
                </section>
              </div> : settingsTab === "keybinds" ? <section className="side-section keybind-settings-section" role="tabpanel">
                <div className="section-head">
                  <span className="section-title">Keybinds</span>
                  <span className="settings-section-tag">Scene</span>
                </div>
                <p className="hint">Choose shortcuts for common scene actions. Click a shortcut, then press the replacement key combination.</p>
                <div className="keybind-list">
                  {([
                    { action: "undo", label: "Undo", description: "Restores the previous object or motion edit. A complete gizmo drag is one step." },
                    { action: "redo", label: "Redo", description: "Reapplies an undone scene edit. A new edit clears the redo stack." },
                    { action: "copy", label: "Copy object", description: "Copies the selected magnet, soft plate, or sensor and its motion target." },
                    { action: "paste", label: "Paste object", description: "Creates a new object and offsets its start and end positions by 2 mm on X." },
                    { action: "addObject", label: "Add object", description: "Opens the scene-object picker for magnets, soft plates, and sensors." },
                    { action: "deleteObject", label: "Delete object", description: "Deletes the selected magnet, soft plate, or sensor from the scene." },
                    { action: "quickSave", label: "Quick save", description: "Saves immediately, or opens the naming dialog for an unsaved project." },
                  ] as const).map(({ action, label, description }) => <div className="keybind-row" key={action}>
                    <div className="keybind-copy">
                      <strong>{label}</strong>
                      <p>{description}</p>
                    </div>
                    <button
                      type="button"
                      className={`keybind-capture-button ${recordingKeybind === action ? "recording" : ""}`}
                      aria-label={`${recordingKeybind === action ? "Cancel changing" : "Change"} ${label.toLowerCase()} shortcut`}
                      aria-pressed={recordingKeybind === action}
                      onClick={() => {
                        setRecordingKeybind((current) => current === action ? null : action);
                        setKeybindError("");
                      }}
                    >{recordingKeybind === action ? "Press shortcut…" : formatKeybind(keybinds[action])}</button>
                  </div>)}
                </div>
                {keybindError && <div className="settings-notice error keybind-error" role="alert">{keybindError}</div>}
                <button
                  type="button"
                  className="secondary-btn keybind-reset"
                  onClick={() => {
                    setKeybinds(cloneDefaultKeybinds());
                    setRecordingKeybind(null);
                    setKeybindError("");
                    announceShortcut("Scene shortcuts reset");
                  }}
                >Reset scene shortcut defaults</button>
                <p className="hint keybind-note">Keybinds are saved for this browser, not inside project files. Object shortcuts are ignored while you type in a text box, number field, or menu; Quick save remains available while editing. Undo/Redo keep up to 50 scene edits in session memory and reset when opening a project, starting a new project, or loading/removing a benchmark. They do not change saved files or Git history. Paste is disabled while prepared motion frames are active; choose Start or End to clear them.</p>
              </section> : <section className="side-section version-history-section" role="tabpanel">
                <div className="section-head">
                  <span className="section-title">{projectName}</span>
                  {projectLibraryStatus.connected && <button className="icon-btn" onClick={exportCurrentProject}>Export</button>}
                </div>
                {projectLibraryStatus.connected && libraryProjects.length > 0 && <div className="library-project-picker">
                  <div className="library-project-picker-title"><span>Projects in repository</span><b>{libraryProjects.length}</b></div>
                  <div className="library-project-list">
                    {libraryProjects.map((item) => <button
                      type="button"
                      className={item.project_id === projectId ? "active" : ""}
                      key={item.project_id}
                      disabled={projectLibraryBusy}
                      onClick={() => openGitHubLibraryProject(item)}
                    >
                      <span>{item.name}</span>
                      <small>{item.project_id === projectId ? "Open" : item.saved_at ? new Date(item.saved_at).toLocaleDateString() : "Saved project"}</small>
                    </button>)}
                  </div>
                </div>}
                {!projectLibraryStatus.connected ? <div className="settings-placeholder">
                  <span className="settings-placeholder-mark" aria-hidden="true">↺</span>
                  <strong>Connect GitHub first</strong>
                  <p>Version history is stored as commits in your shared FluxLab projects repository.</p>
                  <button className="primary-btn" onClick={() => chooseSettingsTab("general")}>Open connection settings</button>
                </div> : projectLibraryBusy && projectVersions.length === 0 ? <div className="history-loading">Loading project history…</div>
                  : projectVersions.length === 0 ? <div className="settings-placeholder">
                    <span className="settings-placeholder-mark" aria-hidden="true">＋</span>
                    <strong>No saved versions</strong>
                    <p>Close Settings and use Save project to create the first GitHub checkpoint for this project.</p>
                  </div> : <div className="version-list" role="region" aria-label="Project versions" tabIndex={0}>
                    {projectVersionRows.map(({ version, isLatest, isLoaded, canRestore, restoreLabel }) => <article className={`version-entry ${isLatest ? "latest" : ""} ${isLoaded ? "loaded" : ""}`} key={version.commit}>
                      <span className="version-node" aria-hidden="true" />
                      <div className="version-copy">
                        <strong>{version.message}</strong>
                        <time dateTime={version.created_at}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(version.created_at))}</time>
                        <code>{version.commit.slice(0, 8)}</code>
                      </div>
                      <div className="version-entry-actions">
                        {isLatest && <span className="current-version-label">Latest</span>}
                        {isLoaded
                          ? <span className="loaded-version-label">Loaded</span>
                          : canRestore && <button className="secondary-btn" disabled={projectLibraryBusy} onClick={() => restoreGitHubProjectVersion(version)}>{restoreLabel}</button>}
                      </div>
                    </article>)}
                  </div>}
                {projectLibraryError && <div className="settings-notice error" role="alert">{projectLibraryError}</div>}
                {projectLibraryMessage && <div className="settings-notice success" role="status">{projectLibraryMessage}</div>}
                {projectLibraryStatus.connected && <p className="history-safety-note">Restoring loads an older snapshot into the workspace. It does not delete later Git commits; saving afterward creates a new checkpoint.</p>}
              </section>}
            </>
          ) : selected ? (
            <>
              <section className="side-section">
                <div className="section-head"><span className="section-title">Magnet inspector</span><button className="icon-btn" onClick={duplicate}>Duplicate</button></div>
                <div className="field"><label>Name</label><input value={selected.name} onChange={(e) => updateMagnet(selected.id, { name: e.target.value })} /></div>
                <div className="field-row" style={{ marginTop: 9 }}>
                  <div className="field"><label>Shape</label><select value={selected.shape} onChange={(e) => { const shape = e.target.value as Shape; updateMagnet(selected.id, { shape, dimensions: shape === "cylinder" ? [5, 3] : [5, 4, 3] }); }}><option value="cylinder">Cylinder</option><option value="cuboid">Cuboid</option></select></div>
                  <div className="field" style={{ gridColumn: "span 2" }}><label>Polarity</label><select value={selected.polarity} onChange={(e) => updateMagnet(selected.id, { polarity: Number(e.target.value) as 1 | -1 })}><option value="1">+Z north</option><option value="-1">−Z north</option></select></div>
                </div>
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 9 }}>Magnetic material</div>
                <div className="field">
                  <label>Material family</label>
                  <select aria-label="Magnet material" value={selected.materialId} onChange={(e) => updateMagnetMaterial(selected.id, { materialId: e.target.value as MagnetMaterialId })}>
                    {MAGNET_MATERIALS.map((material) => <option key={material.id} value={material.id}>{material.label}</option>)}
                    <option value="custom">Custom / legacy remanence</option>
                  </select>
                </div>
                {selectedMaterial && selectedGrade ? (
                  <>
                    <div className="field-row material-fields">
                      <div className="field" style={{ gridColumn: "span 2" }}><label>Grade</label><select aria-label="Magnet grade" value={selected.gradeId} onChange={(e) => updateMagnetMaterial(selected.id, { gradeId: e.target.value })}>{selectedMaterial.grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.label}</option>)}</select></div>
                      <div className="field"><label>Remanence</label><select aria-label="Remanence band" value={selected.remanenceBand} onChange={(e) => updateMagnetMaterial(selected.id, { remanenceBand: e.target.value as RemanenceBand })}><option value="low">Low</option><option value="average">Average</option><option value="high">High</option></select></div>
                    </div>
                    <div className="field">
                      <label>Magnet temperature</label>
                      <div className="field-unit"><input aria-label="Magnet temperature" type="number" step="5" value={selected.temperatureC} onChange={(e) => updateMagnetMaterial(selected.id, { temperatureC: Number(e.target.value) })} /><span>°C</span></div>
                    </div>
                    <div className="material-summary">
                      <div className="material-remanence"><span>Simulated remanence</span><strong>{round(selected.remanence, 3)} mT</strong><small>at {round(selected.temperatureC, 1)} °C</small></div>
                      <div className="mechanical-grid">
                        <span>Br at 20 °C</span><b>{round(remanenceAt20C(selectedGrade, selected.remanenceBand), 1)} mT</b>
                        <span>Published Br</span><b>{rangeLabel(selectedGrade.remanenceMt, "mT")}</b>
                        <span>Temp. coeff.</span><b>{selectedGrade.temperatureCoefficientPctPerC}%/°C</b>
                        <span>Coercivity HcB</span><b>{rangeLabel(selectedGrade.coercivityKaM, "kA/m")}</b>
                        <span>Intrinsic HcJ</span><b>{rangeLabel(selectedGrade.intrinsicCoercivityKaM, "kA/m")}</b>
                        <span>Max working</span><b>{selectedGrade.maxOperatingTemperatureC} °C</b>
                      </div>
                    </div>
                    {selected.temperatureC > selectedGrade.maxOperatingTemperatureC && <div className="material-warning">Temperature exceeds the manufacturer’s continuous working limit. The displayed linear Br estimate is outside the supported operating envelope.</div>}
                    {selectedGrade.dataKind === "typical" && <p className="hint">This datasheet publishes typical values only, so low, average, and high all use the same value. The 23 °C source value is normalized to 20 °C.</p>}
                    <p className="hint">The reversible Br coefficient updates Magpylib’s polarization. HcB and HcJ are reference limits only; this solver does not calculate an operating point or irreversible demagnetization.</p>
                    <a className="datasheet-link" href={selectedGrade.sourceUrl} target="_blank" rel="noreferrer">Open {selectedGrade.sourceName} ↗</a>
                    {selectedGrade.temperatureSourceUrl && <div style={{ marginTop: 5 }}><a className="datasheet-link" href={selectedGrade.temperatureSourceUrl} target="_blank" rel="noreferrer">Open {selectedGrade.temperatureSourceName} ↗</a></div>}
                  </>
                ) : (
                  <>
                    <div className="range-row"><div className="range-head"><span>Measured remanence</span><strong>{selected.remanence} mT</strong></div><input type="range" min="0" max="2000" step="5" value={selected.remanence} onChange={(e) => updateMagnet(selected.id, { remanence: Number(e.target.value) })} /></div>
                    <p className="hint">Custom mode preserves old project files and measured values. It has no automatic grade or temperature correction.</p>
                  </>
                )}
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 9 }}>Current / start transform</div>
                <TripleInput disabled={transformEditingLocked} label="Position" value={selected.position} unit="mm" onChange={(position) => updateMagnet(selected.id, { position })} />
                <TripleInput disabled={transformEditingLocked} label="Rotation" value={selected.rotation} unit="°" onChange={(rotation) => updateMagnet(selected.id, { rotation })} />
              </section>
              {selectedMotionTarget && (
                <section className="side-section motion-target-section">
                  <div className="section-head">
                    <span className="section-title">End transform</span>
                    <button
                      className="icon-btn"
                      disabled={transformEditingLocked}
                      onClick={() => updateMotionTarget(selected.id, { position: [...selected.position] as Vec3, rotation: [...selected.rotation] as Vec3 })}
                    >Use current</button>
                  </div>
                  <TripleInput disabled={transformEditingLocked} label="End position" value={selectedMotionTarget.position} unit="mm" onChange={(position) => updateMotionTarget(selected.id, { position })} />
                  <TripleInput disabled={transformEditingLocked} label="End rotation" value={selectedMotionTarget.rotation} unit="°" onChange={(rotation) => updateMotionTarget(selected.id, { rotation })} />
                  {selectedMotionTarget.hinge ? <>
                    <TripleInput disabled={transformEditingLocked} label="Hinge pivot" value={selectedMotionTarget.hinge.pivot} unit="mm" onChange={pivot=>setNativeHinge(selected,{...selectedMotionTarget.hinge!,pivot})}/>
                    <TripleInput disabled={transformEditingLocked} label="Hinge axis" value={selectedMotionTarget.hinge.axis} unit="" onChange={axis=>setNativeHinge(selected,{...selectedMotionTarget.hinge!,axis})}/>
                    <label>Signed hinge travel (°) <EditableNumberInput ariaLabel="Signed hinge travel" value={selectedMotionTarget.hinge.angleDeg} disabled={transformEditingLocked}
                      min={-180} max={180} precision={2} step={1} onCommit={angleDeg=>setNativeHinge(selected,{...selectedMotionTarget.hinge!,angleDeg})}/></label>
                    <p className="hint">The magnet follows this world-space hinge. Editing end position or rotation switches back to ordinary interpolation.</p>
                  </> : <>
                    <button className="secondary-btn" disabled={transformEditingLocked} onClick={()=>setNativeHinge(selected,
                      {kind:"hinge",pivot:[...selected.position],axis:[0,0,1],angleDeg:0})}>Define hinge motion</button>
                    <p className="hint">Ordinary motion interpolates position and rotation. Defining a hinge replaces this end target with a rotation from Start.</p>
                  </>}
                </section>
              )}
              <section className="side-section geometry-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Geometry</div>
                <div className="field-row">
                  {(selected.shape === "cylinder" ? ["Diameter", "Height"] : ["X", "Y", "Z"]).map((label, index) => <div className="field" key={label}><label>{label}</label><div className="field-unit"><input type="number" min=".1" step=".5" value={selected.dimensions[index]} onChange={(event) => updateMagnetDimension(selected.id, index, Number(event.target.value))} /><span>mm</span></div></div>)}
                </div>
                <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}><input type="checkbox" checked={selected.visible} onChange={(e) => updateMagnet(selected.id, { visible: e.target.checked })} /><span className="object-name">Visible and active</span></label>
                <button className="secondary-btn danger-btn" style={{ width: "100%", marginTop: 8 }} onClick={() => deleteMagnet(selected.id)}>Delete magnet</button>
              </section>
            </>
          ) : selectedSoftBody ? (
            <>
              <section className="side-section">
                <div className="section-head"><span className="section-title">Soft plate inspector</span><button className="icon-btn" onClick={duplicateSoftBody}>Duplicate</button></div>
                <div className="field"><label>Name</label><input value={selectedSoftBody.name} onChange={(event) => updateSoftBody(selectedSoftBody.id, { name: event.target.value })} /></div>
                <div className="field" style={{ marginTop: 9 }}>
                  <label>Material grade / condition</label>
                  <select
                    aria-label="Soft magnetic material"
                    value={selectedSoftBody.materialId}
                    onChange={(event) => updateSoftBody(selectedSoftBody.id, applySoftMaterial(selectedSoftBody, event.target.value))}
                  >
                    {SOFT_MAGNETIC_MATERIALS.map((material) => <option key={material.id} value={material.id}>{material.name}</option>)}
                    <option value={CUSTOM_SOFT_MATERIAL_ID}>Custom linear material</option>
                  </select>
                </div>
              </section>

              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 9 }}>Linear material properties</div>
                <div className="field-row">
                  <div className="field">
                    <label>Relative μr</label>
                    <EditableNumberInput ariaLabel="Relative permeability" min={1} normalize={(value) => Math.max(1, value)} precision={0} step={100} value={selectedSoftBody.relativePermeability} onCommit={(relativePermeability) => updateSoftBody(selectedSoftBody.id, { relativePermeability })} />
                  </div>
                  <div className="field">
                    <label>Saturation ref.</label>
                    <div className="field-unit"><EditableNumberInput ariaLabel="Saturation reference" min={0.001} normalize={(value) => Math.max(.001, value)} precision={3} step={.05} value={selectedSoftBody.saturationReferenceT} onCommit={(saturationReferenceT) => updateSoftBody(selectedSoftBody.id, { saturationReferenceT })} /><span>T</span></div>
                  </div>
                  <div className="field">
                    <label>Coercivity</label>
                    <div className="field-unit"><EditableNumberInput ariaLabel="Soft material coercivity" min={0} normalize={(value) => Math.max(0, value)} precision={1} step={10} value={selectedSoftBody.coercivityAm} onCommit={(coercivityAm) => updateSoftBody(selectedSoftBody.id, { coercivityAm })} /><span>A/m</span></div>
                  </div>
                  <div className="field">
                    <label>Reference temp.</label>
                    <div className="field-unit"><EditableNumberInput ariaLabel="Soft material reference temperature" precision={1} step={5} value={selectedSoftBody.referenceTemperatureC} onCommit={(referenceTemperatureC) => updateSoftBody(selectedSoftBody.id, { referenceTemperatureC })} /><span>°C</span></div>
                  </div>
                </div>
                {selectedSoftMaterial && <div className="material-summary soft-material-summary">
                  <div className="object-name">{selectedSoftMaterial.family}</div>
                  <div className="object-meta">{selectedSoftMaterial.manufacturer} · {selectedSoftMaterial.condition}</div>
                  <div className="mechanical-grid">
                    <span>Reference temp.</span><b>{selectedSoftMaterial.referenceTemperatureC} °C</b>
                    <span>Heat treatment</span><b>{selectedSoftMaterial.heatTreatment}</b>
                  </div>
                  <p className="hint">{nonlinearCpuEnabled && selectedSoftBody.materialId === "aisi-1008-linear-screening"
                    ? "CPU mode solves the generic nonlinear Modelica B–H curve; the saved secant permeability is retained for project compatibility, not frozen into this solve. Source coverage, mesh convergence and bench validation remain separate checks."
                    : selectedSoftMaterial.permeabilityBasis}</p>
                  <p className="hint">{nonlinearCpuEnabled && selectedSoftBody.materialId === "aisi-1008-linear-screening"
                    ? "The 1.6 T reference remains an engineering guard, not a certified saturation polarization. No hysteresis, stock-specific characterization or physical bench validation is provided."
                    : selectedSoftMaterial.limitations}</p>
                </div>}
                {selectedSoftBody.materialId === CUSTOM_SOFT_MATERIAL_ID && <>
                  <div className="field" style={{ marginTop: 9 }}><label>Reference / source name</label><input value={selectedSoftBody.sourceName} onChange={(event) => updateSoftBody(selectedSoftBody.id, { sourceName: event.target.value })} /></div>
                  <div className="field" style={{ marginTop: 9 }}><label>Source URL</label><input value={selectedSoftBody.sourceUrl} onChange={(event) => updateSoftBody(selectedSoftBody.id, { sourceUrl: event.target.value })} /></div>
                  <div className="field" style={{ marginTop: 9 }}><label>Notes and condition</label><textarea value={selectedSoftBody.notes} onChange={(event) => updateSoftBody(selectedSoftBody.id, { notes: event.target.value })} /></div>
                </>}
                {selectedSoftBody.sourceUrl && <a className="datasheet-link" href={selectedSoftBody.sourceUrl} target="_blank" rel="noreferrer">Open {selectedSoftBody.sourceName || "material source"} ↗</a>}
              </section>

              <section className="side-section soft-validity-card">
                <div className="section-head"><span className="section-title">{nonlinearCpuEnabled ? "CPU material checks" : "Linear-model validity"}</span><span className={`validity-badge ${selectedSoftResult?.validity ?? "pending"}`}>{selectedSoftResult?.validity.replaceAll("_", " ") ?? "calculating"}</span></div>
                <div className="mechanical-grid">
                  <span>Peak polarization</span><b>{selectedSoftResult ? `${round(selectedSoftResult.peak_polarization_t, 4)} T` : "—"}</b>
                  <span>Mean polarization</span><b>{selectedSoftResult ? `${round(selectedSoftResult.mean_polarization_t, 4)} T` : "—"}</b>
                  <span>{selectedSoftResult?.response_model?.mode === "nonlinear_bh" ? "Linear guard ratio" : "Saturation ratio"}</span><b>{selectedSoftResult ? `${round(selectedSoftResult.saturation_ratio * 100, 1)}%` : "—"}</b>
                  <span>Mesh cells</span><b>{selectedSoftResult?.cell_count ?? "—"}</b>
                </div>
                <p className="hint">{nonlinearCpuEnabled ? "AISI 1008 uses the generic nonlinear source curve. Other materials retain constant permeability and the reference-based linear warnings. Polarization peaks are sampled; these diagnostics do not establish force convergence or physical validation." : "This is a validity diagnostic, not nonlinear saturation. Near 75% the constant-μ approximation weakens; at 100% the result is an extrapolation."}</p>
              </section>

              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 9 }}>Current / start transform</div>
                <TripleInput disabled={transformEditingLocked} label="Position" value={selectedSoftBody.position} unit="mm" onChange={(position) => updateSoftBody(selectedSoftBody.id, { position })} />
                <TripleInput disabled={transformEditingLocked} label="Rotation" value={selectedSoftBody.rotation} unit="°" onChange={(rotation) => updateSoftBody(selectedSoftBody.id, { rotation })} />
              </section>
              {selectedMotionTarget && <section className="side-section motion-target-section">
                <div className="section-head"><span className="section-title">End transform</span><button className="icon-btn" disabled={transformEditingLocked} onClick={() => updateMotionTarget(selectedSoftBody.id, { position: [...selectedSoftBody.position] as Vec3, rotation: [...selectedSoftBody.rotation] as Vec3 })}>Use current</button></div>
                <TripleInput disabled={transformEditingLocked} label="End position" value={selectedMotionTarget.position} unit="mm" onChange={(position) => updateMotionTarget(selectedSoftBody.id, { position })} />
                <TripleInput disabled={transformEditingLocked} label="End rotation" value={selectedMotionTarget.rotation} unit="°" onChange={(rotation) => updateMotionTarget(selectedSoftBody.id, { rotation })} />
                <p className="hint">The plate moves independently while FluxLab resolves its induced magnetization at every prepared frame.</p>
              </section>}

              <section className="side-section geometry-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Plate geometry</div>
                <div className="field-row">
                  {(["X", "Y", "Z"] as const).map((label, index) => <div className="field" key={label}><label>{label}</label><div className="field-unit"><EditableNumberInput ariaLabel={`Plate ${label} dimension`} min={.05} normalize={(value) => Math.max(.05, value)} precision={2} step={.25} value={selectedSoftBody.dimensions[index]} onCommit={(value) => { const dimensions = [...selectedSoftBody.dimensions] as Vec3; dimensions[index] = value; updateSoftBody(selectedSoftBody.id, { dimensions }); }} /><span>mm</span></div></div>)}
                </div>
                <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}><input type="checkbox" checked={selectedSoftBody.visible} onChange={(event) => updateSoftBody(selectedSoftBody.id, { visible: event.target.checked })} /><span className="object-name">Visible and active</span></label>
                <button className="secondary-btn danger-btn" style={{ width: "100%", marginTop: 8 }} onClick={() => deleteSoftBody(selectedSoftBody.id)}>Delete soft plate</button>
              </section>
            </>
          ) : selectedCadBody ? (
            <>
              <section className="side-section">
                <div className="section-head">
                  <span className="section-title">Imported CAD body</span>
                  <span className="settings-section-tag">STEP</span>
                </div>
                <div className="field"><label>Name</label><input value={selectedCadBody.name} onChange={(event) => updateImportedCadBody(selectedCadBody.id, { name: event.target.value })} /></div>
                <div className="cad-source-summary">
                  <span className="cad-import-body-color" style={{ background: cadBodyColor(selectedCadBody) }} aria-hidden="true" />
                  <div><strong>{selectedCadBody.sourceFileName}</strong><small>Source solid {selectedCadBody.sourceId}</small></div>
                </div>
              </section>

              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 9 }}>Material and simulation role</div>
                <CadBodyMaterialFields body={selectedCadBody} nonlinearCpu={nonlinearCpuEnabled} onChange={(next) => updateImportedCadBody(selectedCadBody.id, next)} />
              </section>

              {selectedCadBody.role === "soft_magnetic" && <section
                className="side-section soft-validity-card"
                data-cad-body-id={selectedCadBody.id}
                data-material-result-ids={simulation?.soft_material_results.map((result) => result.id).join(",") ?? ""}
              >
                <div className="section-head"><span className="section-title">{nonlinearCpuEnabled ? "CPU material checks" : "Linear-model validity"}</span><span className={`validity-badge ${selectedCadSoftResult?.validity ?? "pending"}`}>{selectedCadSoftResult?.validity.replaceAll("_", " ") ?? "calculating"}</span></div>
                <div className="mechanical-grid">
                  <span>Peak polarization</span><b>{selectedCadSoftResult ? `${round(selectedCadSoftResult.peak_polarization_t, 4)} T` : "—"}</b>
                  <span>Mean polarization</span><b>{selectedCadSoftResult ? `${round(selectedCadSoftResult.mean_polarization_t, 4)} T` : "—"}</b>
                  <span>{selectedCadSoftResult?.response_model?.mode === "nonlinear_bh" ? "Linear guard ratio" : "Saturation ratio"}</span><b>{selectedCadSoftResult ? `${round(selectedCadSoftResult.saturation_ratio * 100, 1)}%` : "—"}</b>
                  <span>Solved tetrahedra</span><b>{selectedCadSoftResult?.cell_count ?? "—"}</b>
                  <span>Mesh volume error</span><b>{selectedCadSoftResult?.mesh_volume_error_relative != null ? `${round(selectedCadSoftResult.mesh_volume_error_relative * 100, 2)}%` : "Not checked"}</b>
                  <span>Volume check</span><b>{selectedCadSoftResult?.mesh_volume_check ?? "Unavailable"}</b>
                  {selectedCadSoftResult?.curve_coverage_exceeded_fraction != null && <>
                    <span>Outside curve · sites</span><b>{round(selectedCadSoftResult.curve_coverage_exceeded_fraction * 100, 4)}%</b>
                    {selectedCadSoftResult.curve_coverage_exceeded_volume_fraction != null && <><span>Outside curve · volume</span><b>{round(selectedCadSoftResult.curve_coverage_exceeded_volume_fraction * 100, 4)}%</b></>}
                    <span>Maximum sampled H</span><b>{selectedCadSoftResult.volume_quadrature_audit ? `${round(selectedCadSoftResult.volume_quadrature_audit.maximum_h_am, 0)} A/m` : "—"}</b>
                    <span>Source H limit</span><b>{selectedCadSoftResult.volume_quadrature_audit?.curve_last_h_am != null ? `${round(selectedCadSoftResult.volume_quadrature_audit.curve_last_h_am, 0)} A/m` : "—"}</b>
                  </>}
                  <span>Force convergence</span><b>Not established</b>
                </div>
                <p className="hint">{simulation?.material_solver.mode === "cpu_fem" ? "CPU finite elements use the closed surface. AISI 1008 uses a generic sourced nonlinear B–H curve; other materials retain their linear snapshot and saturation warnings. Mean polarization is volume-weighted; the peak is sampled, not a proven global maximum. Volume and curve coverage do not establish force convergence or physical bench validation." : "Mean polarization is volume-weighted. Mesh volume must agree with the CAD solid within 1%, but passing that check does not prove field or force convergence. This is a linear Method-of-Moments approximation: near 75% of the saturation reference treat it cautiously; at 100% it is an extrapolation, not a nonlinear saturation solution."}</p>
              </section>}

              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 9 }}>Current / start transform</div>
                <TripleInput disabled={transformEditingLocked} label="Position" value={selectedCadBody.position} unit="mm" onChange={(position) => updateImportedCadBody(selectedCadBody.id, { position })} />
                <TripleInput disabled={transformEditingLocked} label="Rotation" value={selectedCadBody.rotation} unit="°" onChange={(rotation) => updateImportedCadBody(selectedCadBody.id, { rotation })} />
              </section>
              {selectedMotionTarget && <section className="side-section motion-target-section">
                <div className="section-head"><span className="section-title">End transform</span><button className="icon-btn" disabled={transformEditingLocked} onClick={() => updateMotionTarget(selectedCadBody.id, { position: [...selectedCadBody.position] as Vec3, rotation: [...selectedCadBody.rotation] as Vec3, hinge: undefined })}>Use current</button></div>
                {selectedMotionTarget.hinge && <>
                  <div className="field" style={{ marginBottom: 9 }}><label>Hinge travel</label><div className="field-unit"><EditableNumberInput ariaLabel="Hinge travel angle" disabled={transformEditingLocked} min={-180} max={180} precision={2} step={.5} value={selectedMotionTarget.hinge.angleDeg} onCommit={(angle) => updateCadHingeAngle(selectedCadBody, selectedMotionTarget, angle)} /><span>°</span></div></div>
                  <TripleInput disabled label="Hinge pivot" value={selectedMotionTarget.hinge.pivot} unit="mm" onChange={() => {}} />
                  <TripleInput disabled label="Hinge axis" value={selectedMotionTarget.hinge.axis} unit="" onChange={() => {}} />
                  {selectedMotionTarget.hinge.seatingTranslation && <TripleInput disabled label="Seating translation" value={selectedMotionTarget.hinge.seatingTranslation} unit="mm" onChange={() => {}} />}
                </>}
                <TripleInput disabled={transformEditingLocked || Boolean(selectedMotionTarget.hinge)} label="End position" value={selectedMotionTarget.position} unit="mm" onChange={(position) => updateMotionTarget(selectedCadBody.id, { position, hinge: undefined })} />
                <TripleInput disabled={transformEditingLocked || Boolean(selectedMotionTarget.hinge)} label="End rotation" value={selectedMotionTarget.rotation} unit="°" onChange={(rotation) => updateMotionTarget(selectedCadBody.id, { rotation, hinge: undefined })} />
                <p className="hint">{selectedMotionTarget.hinge?.seatingTranslation ? "Prescribed flush seating: rotate about the imported hinge, then translate to close the rear-face gap. This is not a fixed-hinge or contact-physics solution. Bodies sharing this motion stay rigidly aligned." : selectedMotionTarget.hinge ? "This body follows an exact circular arc around the imported hinge. Bodies sharing the hinge remain rigidly aligned at every frame." : "Motion preserves this body’s imported mesh and interpolates its rigid transform. A soft-magnetic body is re-solved at every prepared frame."}</p>
              </section>}

              <section className="side-section geometry-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Imported geometry</div>
                <div className="mechanical-grid">
                  <span>Envelope</span><b>{selectedCadBody.boundsMm.dimensions.map((value) => round(value, 2)).join(" × ")} mm</b>
                  <span>Volume</span><b>{round(selectedCadBody.volumeMm3, 2)} mm³</b>
                  <span>Surface</span><b>{selectedCadBody.diagnostics.triangleCount.toLocaleString()} triangles</b>
                  <span>Topology</span><b>{selectedCadBody.diagnostics.closed ? "Closed solid" : `${selectedCadBody.diagnostics.openEdgeCount} open edges`}</b>
                  <span>Preview mesh</span><b>{selectedCadBody.diagnostics.previewCellCount} tetrahedra</b>
                  <span>Refined mesh</span><b>{selectedCadBody.diagnostics.refinedCellCount} tetrahedra</b>
                </div>
                <p className="hint">Geometry dimensions are read-only in v1. Edit the source in Fusion and re-import it when the solid changes.</p>
                {selectedCadBody.role !== "ignored" && <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}><input type="checkbox" checked={selectedCadBody.visible} onChange={(event) => updateImportedCadBody(selectedCadBody.id, { visible: event.target.checked })} /><span className="object-name">Visible and active</span></label>}
                <button className="secondary-btn danger-btn" style={{ width: "100%", marginTop: 8 }} onClick={() => deleteImportedCadBody(selectedCadBody.id)}>Delete imported body</button>
              </section>
            </>
          ) : selectedSensor ? (
            <>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 10 }}>Sensor model</div>
                <div className="field" style={{ marginBottom: 9 }}><label>Name</label><input value={selectedSensor.name} onChange={(e) => updateSensor(selectedSensor.id, { name: e.target.value })} /></div>
                <div className="field"><label>Datasheet part</label><select aria-label="Datasheet part" value={selectedSensor.model} onChange={(e) => { const model = e.target.value as SensorModelId; updateSensor(selectedSensor.id, { model, packageVariant: defaultSensorPackageVariant(model), hallRange: defaultHallRange(model), hallRanges: model === "tmag5170-a1" ? [50, 50, 50] : undefined, supplyVoltage: normalizeDrv5055Supply(selectedSensor.supplyVoltage) }); }}>{Object.entries(SENSOR_MODELS).map(([id, model]) => <option key={id} value={id}>{model.name}</option>)}</select></div>
                {SENSOR_MODELS[selectedSensor.model].packageVariants && <div className="field" style={{ marginTop: 10 }}><label>Package variant</label><select aria-label="Package variant" value={selectedSensor.packageVariant ?? defaultSensorPackageVariant(selectedSensor.model)} onChange={(e) => updateSensor(selectedSensor.id, { packageVariant: e.target.value as SensorPackageVariantId })}>{SENSOR_MODELS[selectedSensor.model].packageVariants?.map((variant) => <option key={variant.id} value={variant.id}>{variant.label}</option>)}</select></div>}
                <div style={{ marginTop: 10 }}><div className="object-name">{sensorModel.technology}</div><div className="object-meta" style={{ marginTop: 4 }}>{sensorModel.detail}</div></div>
                {selectedSensor.model === "tmag5170-a1" && <div style={{ marginTop: 10 }}>
                  <label className="field-label">Per-axis magnetic range</label>
                  <div className="field-row">
                    {(["X", "Y", "Z"] as const).map((axis, index) => {
                      const ranges = normalizeTmag5170Ranges(selectedSensor.hallRanges, selectedSensor.hallRange);
                      return <div className="field" key={axis}><label>{axis}</label><select aria-label={`${axis} magnetic range`} value={ranges[index]} onChange={(event) => {
                        const hallRanges = [...ranges] as Tmag5170Ranges;
                        hallRanges[index] = Number(event.target.value) as Tmag5170Range;
                        updateSensor(selectedSensor.id, { hallRange: hallRanges[0], hallRanges });
                      }}><option value="25">±25</option><option value="50">±50</option><option value="100">±100</option></select></div>;
                    })}
                  </div>
                  <p className="hint" style={{ marginTop: 6 }}>TMAG5170 permits X, Y, and Z to use independent full-scale ranges.</p>
                </div>}
                {selectedSensor.model === "tmag5253" && <div className="field" style={{ marginTop: 10 }}><label>Device option / magnetic range</label><select aria-label="Magnetic range" value={selectedSensor.hallRange} onChange={(e) => updateSensor(selectedSensor.id, { hallRange: Number(e.target.value) as HallRange })}><option value="20">BA1 · ±20 mT</option><option value="40">BA2 · ±40 mT</option><option value="80">BA3 · ±80 mT</option><option value="160">BA4 · ±160 mT</option></select></div>}
                {selectedSensor.model === "drv5055-a3" && <>
                  <div className="field" style={{ marginTop: 10 }}><label>Device option / magnetic range</label><select aria-label="Magnetic range" value={selectedSensor.hallRange} onChange={(e) => updateSensor(selectedSensor.id, { hallRange: Number(e.target.value) as HallRange })}><option value="21">A1 · ±21 mT</option><option value="42">A2 · ±42 mT</option><option value="85">A3 · ±85 mT</option><option value="169">A4 · ±169 mT</option></select></div>
                  <div className="field" style={{ marginTop: 10 }}><label>Supply voltage</label><select aria-label="Supply voltage" value={normalizeDrv5055Supply(selectedSensor.supplyVoltage)} onChange={(e) => updateSensor(selectedSensor.id, { supplyVoltage: Number(e.target.value) as Drv5055SupplyV })}><option value="3.3">3.3 V</option><option value="5">5 V</option></select></div>
                </>}
                <div style={{ marginTop: 8 }}><a className="datasheet-link" href={sensorModel.source} target="_blank" rel="noreferrer">Open source datasheet ↗</a></div>
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 9 }}>Start transform</div>
                <TripleInput disabled={transformEditingLocked} label="Package center position" value={selectedSensor.position} unit="mm" onChange={(position) => updateSensor(selectedSensor.id, { position })} />
                <TripleInput disabled={transformEditingLocked} label="Package rotation" value={selectedSensor.rotation} unit="°" onChange={(rotation) => updateSensor(selectedSensor.id, { rotation })} />
              </section>
              {selectedMotionTarget && <section className="side-section motion-target-section">
                <div className="section-head"><span className="section-title">End transform</span><button className="icon-btn" disabled={transformEditingLocked} onClick={() => updateMotionTarget(selectedSensor.id, { position: [...selectedSensor.position] as Vec3, rotation: [...selectedSensor.rotation] as Vec3 })}>Use start</button></div>
                <TripleInput disabled={transformEditingLocked} label="End package position" value={selectedMotionTarget.position} unit="mm" onChange={(position) => updateMotionTarget(selectedSensor.id, { position })} />
                <TripleInput disabled={transformEditingLocked} label="End package rotation" value={selectedMotionTarget.rotation} unit="°" onChange={(rotation) => updateMotionTarget(selectedSensor.id, { rotation })} />
                <p className="hint">The probe can move independently; FluxLab samples its interpolated sensing site at every prepared frame.</p>
              </section>}
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Mechanical model</div>
                <div className="mechanical-grid">
                  <span>Package</span><b>{sensorModel.packageName}</b>
                  <span>Body</span><b>{sensorModel.bodyMm.join(" × ")} mm</b>
                  {sensorModel.leadLayout === "single-row" ? <>
                    <span>Lead pitch</span><b>{sensorModel.leadPitchMm} mm</b>
                    <span>Supplied leads</span><b>{sensorModel.leadLengthRangeMm?.join("–")} mm</b>
                  </> : <>
                    <span>{sensorModel.packageStyle === "no-lead" ? "Pad span" : "Lead span"}</span><b>{sensorModel.leadSpanMm} mm</b>
                  </>}
                  <span>Active site{sensorModel.sensingOffsetsMm ? "s" : " offset"}</span><b>{sensorModel.sensingOffsetsMm ? `${sensorModel.sensingOffsetsMm.length} sites` : `${sensorModel.sensingOffsetMm.map((value) => round(value, 3)).join(", ")} mm`}</b>
                </div>
                <p className="hint">{sensorModel.mechanicalNote}</p>
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Model interpretation</div>
                <p className="hint">Each gold point in 3D is a physical field observer. Package rotation changes its world position and how the global field resolves onto local axes.</p>
                {selectedSensor.model === "tmag5170-a1" && <p className="hint">Codes model fast 12-bit conversion stored in the upper 12 bits of the signed 16-bit result register. Datasheet sensitivity error, offset, noise, temperature drift, and timing are reported limits, not injected as random error.</p>}
                {selectedSensor.model === "tmag5253" && <p className="hint">The ideal 3.3 V ratiometric transfer uses local Bz and the selected BA sensitivity. Output headroom is limited to 0.2 V through VCC − 0.2 V. Duty-cycle timing and errors are reported, not dynamically injected.</p>}
                {selectedSensor.model === "drv5055-a3" && <p className="hint">The ideal {normalizeDrv5055Supply(selectedSensor.supplyVoltage)} V ratiometric transfer uses local Bz and scales the selected A-option sensitivity with VCC. Output headroom is limited to 0.2 V through VCC − 0.2 V.</p>}
                {selectedSensor.model === "tmag5231-a1c" && <p className="hint">The A1C model applies typical omnipolar |Bz| operate and release thresholds with stateful hysteresis and an active-low push-pull output.</p>}
                {(selectedSensor.model === "tmag5133-d5d" || selectedSensor.model === "tmag5134-b5d") && <p className="hint">The X1LGA package is aligned so its documented in-plane sensitive direction is local X. OUT1 responds to +Bx and OUT2 to −Bx using the selected orderable part’s typical operate and release thresholds with stateful hysteresis. Sampling delay and threshold tolerance are reported specifications, not randomized.</p>}
                {selectedSensor.model === "tmr2584s" && <p className="hint">The ideal full-bridge model uses only local Bz and the datasheet’s signed −0.5 mV/V/G sensitivity. The transfer is qualified through ±20 mT, shown separately from the ±30 mT typical saturation field and ±400 mT absolute maximum.</p>}
                {selectedSensor.model === "ct130" && <p className="hint">The ideal full-bridge model uses only local Bz and the short-form datasheet’s 0.08 mV/V/G sensitivity magnitude. Because that public sheet does not define output polarity, FluxLab uses the explicit convention +Bz → positive Vdiff. The model clips at ±150 mT because Allegro does not disclose a saturation or absolute-maximum field there.</p>}
                {selectedSensor.model === "tad2141" && <p className="hint">Angle and ideal internal bridge values use atan2(By, Bx). The ±0.2° normal-range or ±0.7° extended-range limit is reported, not injected as random error.</p>}
                {selectedSensor.model === "tas8240-baaa" && <p className="hint">Magpylib samples both physical dies. Bridge 1 (COS1) and bridge 2 (SIN2) use site 1; bridge 3 (COS3) and bridge 4 (SIN4) use site 2. Together they form two redundant angle pairs, and the package readout is their vector-field mean.</p>}
                <button className="secondary-btn danger-btn" style={{ width: "100%", marginTop: 10 }} onClick={() => deleteSensor(selectedSensor.id)}>Delete sensor</button>
              </section>
            </>
          ) : (
            <section className="side-section">
              <div className="section-title" style={{ marginBottom: 8 }}>Inspector</div>
              <p className="hint">Select a permanent magnet, soft plate, or sensor probe from the scene list to edit it.</p>
              <button className="primary-btn" style={{ width: "100%", marginTop: 8 }} onClick={addSensor}>+ Add sensor probe</button>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
