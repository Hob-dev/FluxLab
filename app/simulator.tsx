"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, Line, OrbitControls, TransformControls } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  calculateTad2141,
  calculateTmag5170,
  HallRange,
  normalizeSensorModel,
  SENSOR_MODELS,
  SensorModelId,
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

type Vec3 = [number, number, number];
type Shape = "cylinder" | "cuboid";
type CameraView = "iso" | "front" | "back" | "left" | "right" | "top" | "bottom";
type CameraViewRequest = { id: number; view: CameraView; direction: Vec3 };

type Magnet = {
  id: string;
  name: string;
  shape: Shape;
  position: Vec3;
  rotation: Vec3;
  dimensions: number[];
  remanence: number;
  materialId: MagnetMaterialId;
  gradeId: string;
  remanenceBand: RemanenceBand;
  temperatureC: number;
  polarity: 1 | -1;
  visible: boolean;
};

type Sensor = { id: string; name: string; position: Vec3; rotation: Vec3; model: SensorModelId; hallRange: HallRange };
type PlaneData = { points: Vec3[]; vectors: Vec3[]; magnitudes: number[] };
type Simulation = {
  sensor_fields: Record<string, { local: Vec3; global: Vec3; sample_position: Vec3 }>;
  plane: PlaneData;
  lines: Vec3[][];
  engine: string;
};

const API = "http://127.0.0.1:8000";
const defaultRemanence = materialRemanence(DEFAULT_MATERIAL_SETTINGS);
const CAMERA_DIRECTIONS: Record<CameraView, Vec3> = {
  iso: [1, 1, 1],
  front: [0, 0, 1],
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
};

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
  { id: "sensor-1", name: "Sensor probe 1", position: [0, 0, -4], rotation: [0, 0, 0], model: "tmag5170-a1", hallRange: 50 },
];

const round = (value: number, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const magnitude = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const rangeLabel = (range: [number, number], unit: string) => range[0] === range[1]
  ? `${round(range[0], 1)} ${unit}`
  : `${round(range[0], 1)}–${round(range[1], 1)} ${unit}`;

function PoleMagnet({ magnet, selected, onSelect, onTransform, transformMode }: {
  magnet: Magnet;
  selected: boolean;
  onSelect: () => void;
  onTransform: (position: Vec3, rotation: Vec3) => void;
  transformMode: "translate" | "rotate";
}) {
  const group = useRef<THREE.Group>(null);
  const scale = 0.001;
  const rotation = magnet.rotation.map((v) => THREE.MathUtils.degToRad(v)) as Vec3;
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

  if (!selected) return content;
  return (
    <TransformControls
      mode={transformMode}
      size={0.7}
      onObjectChange={() => {
        const p = group.current?.position;
        const r = group.current?.rotation;
        if (p && r) onTransform(
          [p.x / scale, p.y / scale, p.z / scale],
          [THREE.MathUtils.radToDeg(r.x), THREE.MathUtils.radToDeg(r.y), THREE.MathUtils.radToDeg(r.z)],
        );
      }}
    >
      {content}
    </TransformControls>
  );
}

function SensorModel({ sensor, selected, onSelect }: { sensor: Sensor; selected: boolean; onSelect: () => void }) {
  const scale = 0.001;
  const rotation = sensor.rotation.map((v) => THREE.MathUtils.degToRad(v)) as Vec3;
  const definition = SENSOR_MODELS[sensor.model];
  const body = definition.bodyMm.map((v) => v * scale) as Vec3;
  const sensingOffset = definition.sensingOffsetMm.map((v) => v * scale) as Vec3;
  const leadAxisIndex = definition.leadAxis === "x" ? 0 : 1;
  const rowAxisIndex = leadAxisIndex === 0 ? 1 : 0;
  const leadLength = Math.max(0.0002, (definition.leadSpanMm * scale - body[leadAxisIndex]) / 2);
  const leadSize: Vec3 = definition.leadAxis === "x" ? [leadLength, 0.00024, 0.00012] : [0.00024, leadLength, 0.00012];
  return (
    <group position={sensor.position.map((v) => v * scale) as Vec3} rotation={rotation} onClick={(event) => { event.stopPropagation(); onSelect(); }}>
      <mesh>
        <boxGeometry args={body} />
        <meshStandardMaterial color={selected ? "#167a5a" : "#212d29"} roughness={0.65} />
      </mesh>
      {[-1, 1].flatMap((side) => Array.from({ length: definition.pinsPerSide }, (_, index) => {
        const alongRow = definition.pinsPerSide === 1 ? 0 : (index / (definition.pinsPerSide - 1) - .5) * body[rowAxisIndex] * .72;
        const leadCenter = side * (body[leadAxisIndex] / 2 + leadLength / 2);
        const position: Vec3 = definition.leadAxis === "x" ? [leadCenter, alongRow, -body[2] * .32] : [alongRow, leadCenter, -body[2] * .32];
        return <mesh key={`${side}-${index}`} position={position}><boxGeometry args={leadSize} /><meshStandardMaterial color="#b8b9b6" metalness={.55} roughness={.35} /></mesh>;
      }))}
      <mesh position={[body[0] * .34, body[1] * .34, body[2] * .51]}>
        <sphereGeometry args={[0.00016, 16, 8]} />
        <meshStandardMaterial color="#f4eee0" />
      </mesh>
      <mesh position={sensingOffset}>
        <sphereGeometry args={[0.00018, 16, 8]} />
        <meshBasicMaterial color="#f0b447" depthTest={false} />
      </mesh>
      <primitive object={new THREE.ArrowHelper(new THREE.Vector3(1,0,0), new THREE.Vector3(), .004, 0xdb5f52, .001, .0006)} />
      <primitive object={new THREE.ArrowHelper(new THREE.Vector3(0,1,0), new THREE.Vector3(), .004, 0x167a5a, .001, .0006)} />
      <primitive object={new THREE.ArrowHelper(new THREE.Vector3(0,0,1), new THREE.Vector3(), .004, 0x3f69c5, .001, .0006)} />
    </group>
  );
}

function FieldArrow({ point, vector, max }: { point: Vec3; vector: Vec3; max: number }) {
  const object = useMemo(() => {
    const direction = new THREE.Vector3(...vector);
    const strength = direction.length();
    if (strength < 1e-9) direction.set(0, 1, 0); else direction.normalize();
    const length = 0.00035 + 0.00135 * Math.min(1, strength / Math.max(max, 0.001));
    return new THREE.ArrowHelper(direction, new THREE.Vector3(...point.map((v) => v / 1000) as Vec3), length, 0x167a5a, length * .28, length * .16);
  }, [point, vector, max]);
  return <primitive object={object} />;
}

function SceneCameraControls({ request }: { request: CameraViewRequest | null }) {
  const { camera, invalidate } = useThree();
  const controls = useRef<OrbitControlsImpl>(null);
  const animation = useRef<{
    elapsed: number;
    start: THREE.Vector3;
    end: THREE.Vector3;
    target: THREE.Vector3;
    startUp: THREE.Vector3;
    endUp: THREE.Vector3;
  } | null>(null);

  useEffect(() => {
    if (!request) return;
    const target = controls.current?.target.clone() ?? new THREE.Vector3();
    const distance = Math.max(camera.position.distanceTo(target), 0.001);
    const direction = new THREE.Vector3(...request.direction).normalize();
    const endUp = Math.abs(direction.y) > 0.9
      ? new THREE.Vector3(0, 0, direction.y > 0 ? -1 : 1)
      : new THREE.Vector3(0, 1, 0);
    animation.current = {
      elapsed: 0,
      start: camera.position.clone(),
      end: target.clone().addScaledVector(direction, distance),
      target,
      startUp: camera.up.clone(),
      endUp,
    };
    invalidate();
  }, [camera, invalidate, request]);

  useFrame((_, delta) => {
    const current = animation.current;
    if (!current) return;
    current.elapsed += delta;
    const progress = Math.min(1, current.elapsed / 0.32);
    const eased = 1 - (1 - progress) ** 3;
    camera.position.lerpVectors(current.start, current.end, eased);
    camera.up.lerpVectors(current.startUp, current.endUp, eased).normalize();
    camera.lookAt(current.target);
    invalidate();
    if (progress === 1) {
      animation.current = null;
      controls.current?.update();
    }
  });

  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.08} />;
}

function ViewCubeControl({ activeView, onView }: { activeView: CameraView; onView: (view: CameraView) => void }) {
  const face = (view: CameraView, label: string, className: string) => (
    <button type="button" className={`view-cube-face ${className} ${activeView === view ? "active" : ""}`} aria-label={`${label} view`} title={`${label} view`} onClick={() => onView(view)}>{label}</button>
  );
  return (
    <div className="view-cube-control" role="group" aria-label="Camera views">
      <div className="view-cube-heading"><span>View</span><button type="button" className={activeView === "iso" ? "active" : ""} onClick={() => onView("iso")} title="Isometric view">ISO</button></div>
      <div className="view-cube-stage">
        <div className="view-cube-shape">
          {face("top", "TOP", "view-cube-top")}
          {face("front", "FRONT", "view-cube-front")}
          {face("right", "RIGHT", "view-cube-right")}
        </div>
      </div>
      <div className="view-cube-opposites">
        {(["left", "back", "bottom"] as CameraView[]).map((view) => <button type="button" className={activeView === view ? "active" : ""} key={view} onClick={() => onView(view)}>{view}</button>)}
      </div>
    </div>
  );
}

function MagneticScene({ magnets, sensors, simulation, selectedId, onSelect, onMove, onRotate, transformMode, showArrows, showLines }: {
  magnets: Magnet[];
  sensors: Sensor[];
  simulation: Simulation | null;
  selectedId: string;
  onSelect: (id: string) => void;
  onMove: (id: string, position: Vec3) => void;
  onRotate: (id: string, rotation: Vec3) => void;
  transformMode: "translate" | "rotate";
  showArrows: boolean;
  showLines: boolean;
}) {
  const max = simulation?.plane.magnitudes.reduce((a, b) => Math.max(a, b), 0) ?? 1;
  const requestId = useRef(0);
  const [activeView, setActiveView] = useState<CameraView>("iso");
  const [viewRequest, setViewRequest] = useState<CameraViewRequest | null>(null);
  const selectView = (view: CameraView) => {
    requestId.current += 1;
    setActiveView(view);
    setViewRequest({ id: requestId.current, view, direction: CAMERA_DIRECTIONS[view] });
  };
  return (
    <>
      <Canvas camera={{ position: [0.024, 0.021, 0.025], fov: 43, near: 0.0001, far: 10 }} onPointerMissed={() => onSelect("")}>
        <color attach="background" args={["#e9e9e3"]} />
        <ambientLight intensity={1.5} />
        <directionalLight position={[.02,.03,.04]} intensity={2.2} />
        <Grid args={[.04, .04]} cellSize={.001} sectionSize={.005} cellColor="#c7cbc5" sectionColor="#9ca69f" fadeDistance={.065} infiniteGrid />
        <axesHelper args={[.014]} />
        {magnets.map((magnet) => (
          <PoleMagnet key={magnet.id} magnet={magnet} selected={selectedId === magnet.id} onSelect={() => onSelect(magnet.id)} onTransform={(position, rotation) => { onMove(magnet.id, position); if (transformMode === "rotate") onRotate(magnet.id, rotation); }} transformMode={transformMode} />
        ))}
        {sensors.map((sensor) => <SensorModel key={sensor.id} sensor={sensor} selected={selectedId === sensor.id} onSelect={() => onSelect(sensor.id)} />)}
        {showArrows && simulation?.plane.points.map((point, i) => <FieldArrow key={i} point={point} vector={simulation.plane.vectors[i]} max={max} />)}
        {showLines && simulation?.lines.map((points, i) => points.length > 1 && (
          <Line key={i} points={points.map((p) => p.map((v) => v / 1000) as Vec3)} color="#d89533" lineWidth={1.25} transparent opacity={0.78} />
        ))}
        <SceneCameraControls request={viewRequest} />
      </Canvas>
      <ViewCubeControl activeView={activeView} onView={selectView} />
    </>
  );
}

function TripleInput({ label, value, unit, onChange }: { label: string; value: Vec3; unit: string; onChange: (next: Vec3) => void }) {
  return (
    <>
      <div className="section-title" style={{ marginBottom: 7 }}>{label}</div>
      <div className="field-row">
        {(["X", "Y", "Z"] as const).map((axis, index) => (
          <div className="field" key={axis}>
            <label>{axis}</label>
            <div className="field-unit">
              <input type="number" step={unit === "°" ? 5 : .5} value={round(value[index], 2)} onChange={(e) => { const n = [...value] as Vec3; n[index] = Number(e.target.value); onChange(n); }} />
              <span>{unit}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function HallTransferChart({ result }: { result: ReturnType<typeof calculateTmag5170> }) {
  const colors = ["#db5f52", "#167a5a", "#3f69c5"];
  const labels = ["X", "Y", "Z"];
  const markerX = (field: number) => 18 + Math.max(0, Math.min(1, (field + result.rangeMt) / (2 * result.rangeMt))) * 284;
  const markerY = (code: number) => 96 - (code + 2048) / 4095 * 76;
  return (
    <div className="sensor-chart">
      <div className="chart-title"><span>Signed transfer</span><span>−{result.rangeMt} to +{result.rangeMt} mT</span></div>
      <svg viewBox="0 0 320 112" role="img" aria-label="TMAG5170 signed field to 12-bit result transfer graph">
        <line x1="18" y1="58" x2="302" y2="58" className="chart-grid" />
        <line x1="160" y1="16" x2="160" y2="100" className="chart-grid" />
        <path d="M 18 96 L 302 20" className="chart-line" />
        {result.axes.map((axis, index) => (
          <g key={labels[index]}>
            <line x1={markerX(axis.fieldMt)} y1="100" x2={markerX(axis.fieldMt)} y2={markerY(axis.code12)} stroke={colors[index]} strokeDasharray="2 3" opacity=".5" />
            <circle cx={markerX(axis.fieldMt)} cy={markerY(axis.code12)} r="4" fill={colors[index]} />
            <text x={markerX(axis.fieldMt) + 6} y={markerY(axis.code12) - 5} fill={colors[index]}>{labels[index]}</text>
          </g>
        ))}
        <text x="18" y="109">−FS</text><text x="151" y="109">0</text><text x="287" y="109">+FS</text>
      </svg>
    </div>
  );
}

function TmrWaveformChart({ result }: { result: ReturnType<typeof calculateTad2141> }) {
  const points = Array.from({ length: 73 }, (_, index) => index * 5);
  const path = (kind: "sin" | "cos") => points.map((angle, index) => {
    const value = kind === "sin" ? Math.sin(angle * Math.PI / 180) : Math.cos(angle * Math.PI / 180);
    return `${index === 0 ? "M" : "L"} ${18 + angle / 360 * 284} ${58 - value * 36}`;
  }).join(" ");
  const markerX = 18 + result.angleDeg / 360 * 284;
  return (
    <div className="sensor-chart">
      <div className="chart-title"><span>Ideal internal TMR bridges</span><span>cos X · sin Y</span></div>
      <svg viewBox="0 0 320 112" role="img" aria-label="TAD2141 ideal sine and cosine bridge waveforms">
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

export default function Simulator() {
  const [magnets, setMagnets] = useState<Magnet[]>(initialMagnets);
  const [sensors, setSensors] = useState<Sensor[]>(initialSensors);
  const [selectedId, setSelectedId] = useState("magnet-1");
  const [plane, setPlane] = useState<"xy" | "xz" | "yz">("xy");
  const [planeOffset, setPlaneOffset] = useState(0);
  const [showLines, setShowLines] = useState(true);
  const [showArrows, setShowArrows] = useState(true);
  const [transformMode, setTransformMode] = useState<"translate" | "rotate">("translate");
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);

  const selected = magnets.find((m) => m.id === selectedId) ?? null;
  const selectedSensor = sensors.find((item) => item.id === selectedId) ?? null;
  const activeSensor = selectedSensor ?? sensors[0] ?? null;
  const sensorModel = SENSOR_MODELS[activeSensor?.model ?? "tmag5170-a1"];
  const selectedMaterial = selected ? getMaterial(selected.materialId) : null;
  const selectedGrade = selected ? getGrade(selected.materialId, selected.gradeId) : null;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const response = await fetch(`${API}/api/simulate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            magnets,
            sensors: sensors.map((sensor) => ({
              ...sensor,
              sensing_offset: SENSOR_MODELS[sensor.model].sensingOffsetMm,
            })),
            plane,
            plane_offset: planeOffset,
            span: 28,
            resolution: 13,
            field_lines: showLines,
          }),
        });
        if (!response.ok) throw new Error(`Physics service returned ${response.status}`);
        setSimulation(await response.json());
        setError("");
      } catch (cause) {
        if ((cause as Error).name !== "AbortError") setError("The Magpylib service is not reachable. Start it with start-simulator.ps1.");
      } finally {
        setBusy(false);
      }
    }, 160);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [magnets, sensors, plane, planeOffset, showLines]);

  const updateMagnet = (id: string, patch: Partial<Magnet>) => setMagnets((items) => items.map((m) => m.id === id ? { ...m, ...patch } : m));
  const updateMagnetMaterial = (id: string, patch: Partial<MaterialSettings>) => setMagnets((items) => items.map((magnet) => {
    if (magnet.id !== id) return magnet;
    const settings = normalizeMaterialSettings({ ...magnet, ...patch });
    return {
      ...magnet,
      ...settings,
      remanence: Number(materialRemanence(settings, magnet.remanence).toFixed(3)),
    };
  }));
  const updateSensor = (id: string, patch: Partial<Sensor>) => setSensors((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  const addSensor = () => {
    const id = `sensor-${Date.now()}`;
    const index = sensors.length + 1;
    const next: Sensor = {
      id,
      name: `Sensor probe ${index}`,
      position: [0, Math.min(8, (index - 1) * 3), -4],
      rotation: [0, 0, 0],
      model: "tmag5170-a1",
      hallRange: 50,
    };
    setSensors((items) => [...items, next]);
    setSelectedId(id);
  };
  const addMagnet = (shape: Shape) => {
    const id = `magnet-${Date.now()}`;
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
    setMagnets((items) => [...items, next]);
    setSelectedId(id);
  };

  const duplicate = () => {
    if (!selected) return;
    const id = `magnet-${crypto.randomUUID()}`;
    const copy = { ...selected, id, name: `${selected.name} copy`, position: selected.position.map((v, i) => v + (i === 0 ? 2 : 0)) as Vec3 };
    setMagnets((items) => [...items, copy]);
    setSelectedId(id);
  };

  const exportProject = () => {
    const blob = new Blob([JSON.stringify({ version: 4, magnets, sensors, view: { plane, planeOffset } }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "fluxlab-project.json";
    link.click();
    URL.revokeObjectURL(url);
  };

  const importProject = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const project = JSON.parse(await file.text());
      if (!Array.isArray(project.magnets)) throw new Error();
      const importedSensors = Array.isArray(project.sensors)
        ? project.sensors
        : project.sensor && project.sensorEnabled !== false
          ? [{ id: "sensor-1", name: "Sensor probe 1", ...project.sensor }]
          : [];
      setMagnets(project.magnets.map((magnet: Partial<Magnet>) => {
        const settings = normalizeMaterialSettings(magnet);
        const legacyRemanence = Number.isFinite(magnet.remanence) ? Number(magnet.remanence) : 1200;
        return {
          id: magnet.id ?? `magnet-${Date.now()}`,
          name: magnet.name ?? "Magnet",
          shape: magnet.shape === "cuboid" ? "cuboid" : "cylinder",
          position: magnet.position ?? [0, 0, 0],
          rotation: magnet.rotation ?? [0, 0, 0],
          dimensions: magnet.dimensions ?? (magnet.shape === "cuboid" ? [5, 4, 3] : [5, 3]),
          polarity: magnet.polarity === -1 ? -1 : 1,
          visible: magnet.visible !== false,
          ...settings,
          remanence: Number(materialRemanence(settings, legacyRemanence).toFixed(3)),
        };
      }));
      setSensors(importedSensors.map((sensor: Partial<Sensor> & { id?: string; name?: string }) => ({
        id: sensor.id ?? `sensor-${Date.now()}`,
        name: sensor.name ?? "Sensor probe",
        position: sensor.position ?? [0, 0, -4],
        rotation: sensor.rotation ?? [0, 0, 0],
        model: normalizeSensorModel(sensor.model),
        hallRange: sensor.hallRange === 25 || sensor.hallRange === 100 ? sensor.hallRange : 50,
      })));
      setPlane(project.view?.plane ?? "xy");
      setPlaneOffset(project.view?.planeOffset ?? 0);
      setSelectedId(project.magnets[0]?.id ?? "");
    } catch { setError("That file is not a valid FluxLab project."); }
    event.target.value = "";
  };

  const b = (activeSensor ? simulation?.sensor_fields[activeSensor.id]?.local : null) ?? [0, 0, 0] as Vec3;
  const bMag = magnitude(b);
  const hallResult = activeSensor?.model === "tmag5170-a1" ? calculateTmag5170(b, activeSensor.hallRange) : null;
  const tmrResult = activeSensor?.model === "tad2141" ? calculateTad2141(b) : null;
  const samplePosition = activeSensor ? simulation?.sensor_fields[activeSensor.id]?.sample_position : null;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark">Φ</div>
        <div className="brand">FluxLab</div>
        <div className="tagline">Multi-magnet sensor workspace</div>
        <div className="top-spacer" />
        <div className="status-pill"><span className="status-dot" />{busy ? "Calculating" : simulation?.engine ?? "Physics offline"}</div>
        <button className="secondary-btn" onClick={() => fileInput.current?.click()}>Open</button>
        <input ref={fileInput} type="file" accept="application/json" hidden onChange={importProject} />
        <button className="primary-btn" onClick={exportProject}>Save project</button>
      </header>

      <div className="workspace">
        <aside className="sidebar left">
          <section className="side-section">
            <div className="section-head"><span className="section-title">Scene objects</span><span className="hint">{magnets.length + sensors.length}</span></div>
            {magnets.map((magnet) => (
              <button key={magnet.id} className={`object-card ${selectedId === magnet.id ? "selected" : ""}`} onClick={() => setSelectedId(magnet.id)}>
                <span className="object-icon">{magnet.shape === "cylinder" ? "●" : "◆"}</span>
                <span><div className="object-name">{magnet.name}</div><div className="object-meta">{getMaterial(magnet.materialId)?.shortLabel ?? "Custom"}{magnet.gradeId === "custom" ? "" : ` / ${magnet.gradeId}`} · {round(magnet.remanence, 1)} mT</div></span>
                <span className="visible-dot" style={{ opacity: magnet.visible ? 1 : .18 }} />
              </button>
            ))}
            {sensors.map((item) => {
              const model = SENSOR_MODELS[item.model];
              return <button key={item.id} className={`object-card ${selectedId === item.id ? "selected" : ""}`} onClick={() => setSelectedId(item.id)}>
                <span className="object-icon">⊹</span>
                <span><div className="object-name">{item.name}</div><div className="object-meta">{model.technology}</div></span>
                <span className="visible-dot" />
              </button>;
            })}
            <div className="add-row" style={{ marginTop: 9, gridTemplateColumns: "1fr 1fr 1fr" }}>
              <button className="secondary-btn" onClick={() => addMagnet("cylinder")}>+ Cylinder</button>
              <button className="secondary-btn" onClick={() => addMagnet("cuboid")}>+ Cuboid</button>
              <button className="secondary-btn" onClick={addSensor}>+ Sensor</button>
            </div>
          </section>

          <section className="side-section">
            <div className="section-title" style={{ marginBottom: 10 }}>Visualization</div>
            <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}>
              <input type="checkbox" checked={showLines} onChange={(e) => setShowLines(e.target.checked)} />
              <span><div className="object-name">Field lines</div><div className="object-meta">Trace the combined vector field</div></span>
            </label>
            <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}>
              <input type="checkbox" checked={showArrows} onChange={(e) => setShowArrows(e.target.checked)} />
              <span><div className="object-name">Vector plane</div><div className="object-meta">Direction and relative strength</div></span>
            </label>
            <div className="field-row" style={{ marginTop: 10 }}>
              <div className="field"><label>Plane</label><select value={plane} onChange={(e) => setPlane(e.target.value as typeof plane)}><option value="xy">XY</option><option value="xz">XZ</option><option value="yz">YZ</option></select></div>
              <div className="field" style={{ gridColumn: "span 2" }}><label>Offset (mm)</label><input type="number" step=".5" value={planeOffset} onChange={(e) => setPlaneOffset(Number(e.target.value))} /></div>
            </div>
          </section>

          <section className="side-section">
            <div className="section-title" style={{ marginBottom: 8 }}>Model boundary</div>
            <p className="hint">Permanent magnets in air with grade-based, temperature-adjusted remanence. Coercivity is reported as a limit; steel, shielding, saturation, irreversible demagnetization, and thermal aging still require an FEM/material solver.</p>
          </section>
        </aside>

        <section className="center">
          <div className="viewport">
            <div className="canvas-wrap">
              <MagneticScene magnets={magnets} sensors={sensors} simulation={simulation} selectedId={selectedId} onSelect={setSelectedId} onMove={(id, position) => updateMagnet(id, { position })} onRotate={(id, rotation) => updateMagnet(id, { rotation })} transformMode={transformMode} showArrows={showArrows} showLines={showLines} />
            </div>
            <div className="view-toolbar">
              <button className={transformMode === "translate" ? "primary-btn" : "icon-btn"} onClick={() => setTransformMode("translate")}>Move</button>
              <button className={transformMode === "rotate" ? "primary-btn" : "icon-btn"} onClick={() => setTransformMode("rotate")}>Rotate</button>
            </div>
            {error && <div className="error-banner">{error}</div>}
            <div className="legend">
              <span className="legend-item"><i className="swatch" style={{ background: "var(--north)" }} /> North face</span>
              <span className="legend-item"><i className="swatch" style={{ background: "var(--south)" }} /> South face</span>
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
                <span>Sensing center</span>
                <strong>{samplePosition ? samplePosition.map((value) => round(value, 3)).join(", ") : "—"} mm</strong>
              </div>
              <p className="hint">The field is sampled at the datasheet sensing center, then rotated into the package’s local X/Y/Z axes.</p>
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
                    <div className="model-foot">Fast 12-bit mode · {round(hallResult.lsbUt, 2)} µT/code · signed two’s complement</div>
                  </div>
                  <HallTransferChart result={hallResult} />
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
                  <TmrWaveformChart result={tmrResult} />
                </div>
              )}
            </div>
          </div>
        </section>

        <aside className="sidebar right">
          {selected ? (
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
                <TripleInput label="Position" value={selected.position} unit="mm" onChange={(position) => updateMagnet(selected.id, { position })} />
                <TripleInput label="Rotation" value={selected.rotation} unit="°" onChange={(rotation) => updateMagnet(selected.id, { rotation })} />
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Geometry</div>
                <div className="field-row">
                  {selected.shape === "cylinder" ? ["Diameter", "Height"].map((label, i) => <div className="field" key={label}><label>{label}</label><div className="field-unit"><input type="number" min=".1" step=".5" value={selected.dimensions[i]} onChange={(e) => { const dimensions = [...selected.dimensions]; dimensions[i] = Number(e.target.value); updateMagnet(selected.id, { dimensions }); }} /><span>mm</span></div></div>) : ["X", "Y", "Z"].map((label, i) => <div className="field" key={label}><label>{label}</label><div className="field-unit"><input type="number" min=".1" step=".5" value={selected.dimensions[i]} onChange={(e) => { const dimensions = [...selected.dimensions]; dimensions[i] = Number(e.target.value); updateMagnet(selected.id, { dimensions }); }} /><span>mm</span></div></div>)}
                </div>
                <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}><input type="checkbox" checked={selected.visible} onChange={(e) => updateMagnet(selected.id, { visible: e.target.checked })} /><span className="object-name">Visible and active</span></label>
                <button className="secondary-btn danger-btn" style={{ width: "100%", marginTop: 8 }} onClick={() => { setMagnets((items) => items.filter((m) => m.id !== selected.id)); setSelectedId(""); }}>Delete magnet</button>
              </section>
            </>
          ) : selectedSensor ? (
            <>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 10 }}>Sensor model</div>
                <div className="field" style={{ marginBottom: 9 }}><label>Name</label><input value={selectedSensor.name} onChange={(e) => updateSensor(selectedSensor.id, { name: e.target.value })} /></div>
                <div className="field"><label>Datasheet part</label><select aria-label="Datasheet part" value={selectedSensor.model} onChange={(e) => updateSensor(selectedSensor.id, { model: e.target.value as SensorModelId })}>{Object.entries(SENSOR_MODELS).map(([id, model]) => <option key={id} value={id}>{model.name}</option>)}</select></div>
                <div style={{ marginTop: 10 }}><div className="object-name">{sensorModel.technology}</div><div className="object-meta" style={{ marginTop: 4 }}>{sensorModel.detail}</div></div>
                {selectedSensor.model === "tmag5170-a1" && <div className="field" style={{ marginTop: 10 }}><label>Magnetic range</label><select aria-label="Magnetic range" value={selectedSensor.hallRange} onChange={(e) => updateSensor(selectedSensor.id, { hallRange: Number(e.target.value) as HallRange })}><option value="25">±25 mT</option><option value="50">±50 mT</option><option value="100">±100 mT</option></select></div>}
                <div style={{ marginTop: 8 }}><a className="datasheet-link" href={sensorModel.source} target="_blank" rel="noreferrer">Open source datasheet ↗</a></div>
              </section>
              <section className="side-section">
                <TripleInput label="Package center position" value={selectedSensor.position} unit="mm" onChange={(position) => updateSensor(selectedSensor.id, { position })} />
                <TripleInput label="Package rotation" value={selectedSensor.rotation} unit="°" onChange={(rotation) => updateSensor(selectedSensor.id, { rotation })} />
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Mechanical model</div>
                <div className="mechanical-grid"><span>Package</span><b>{sensorModel.packageName}</b><span>Body</span><b>{sensorModel.bodyMm.join(" × ")} mm</b><span>Lead span</span><b>{sensorModel.leadSpanMm} mm</b><span>Active offset</span><b>{sensorModel.sensingOffsetMm.map((value) => round(value, 2)).join(", ")} mm</b></div>
                <p className="hint">{sensorModel.mechanicalNote}</p>
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Model interpretation</div>
                <p className="hint">The gold point in 3D is the field observer. Package rotation changes both its world position and how the global field resolves onto local axes.</p>
                {selectedSensor.model === "tmag5170-a1" && <p className="hint">Codes model fast 12-bit conversion stored in the upper 12 bits of the signed 16-bit result register. Datasheet sensitivity error, offset, noise, temperature drift, and timing are reported limits, not injected as random error.</p>}
                {selectedSensor.model === "tad2141" && <p className="hint">Angle and ideal internal bridge values use atan2(By, Bx). The ±0.2° normal-range or ±0.7° extended-range limit is reported, not injected as random error.</p>}
                <button className="secondary-btn danger-btn" style={{ width: "100%", marginTop: 10 }} onClick={() => { setSensors((items) => items.filter((item) => item.id !== selectedSensor.id)); setSelectedId(""); }}>Delete sensor</button>
              </section>
            </>
          ) : (
            <section className="side-section">
              <div className="section-title" style={{ marginBottom: 8 }}>Inspector</div>
              <p className="hint">Select a magnet or sensor probe from the scene list to edit it.</p>
              <button className="primary-btn" style={{ width: "100%", marginTop: 8 }} onClick={addSensor}>+ Add sensor probe</button>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
