"use client";

import { Canvas } from "@react-three/fiber";
import { Grid, Line, OrbitControls, TransformControls } from "@react-three/drei";
import * as THREE from "three";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

type Vec3 = [number, number, number];
type Shape = "cylinder" | "cuboid";

type Magnet = {
  id: string;
  name: string;
  shape: Shape;
  position: Vec3;
  rotation: Vec3;
  dimensions: number[];
  remanence: number;
  polarity: 1 | -1;
  visible: boolean;
};

type Sensor = { id: string; name: string; position: Vec3; rotation: Vec3; model: string };
type PlaneData = { points: Vec3[]; vectors: Vec3[]; magnitudes: number[] };
type Simulation = {
  sensor_fields: Record<string, { local: Vec3; global: Vec3 }>;
  plane: PlaneData;
  lines: Vec3[][];
  engine: string;
};

const API = "http://127.0.0.1:8000";

const SENSOR_MODELS = {
  "tmag5170-a1": {
    name: "TI TMAG5170 A1",
    technology: "3-axis Hall effect",
    range: 100,
    detail: "12-bit digital field output · ±100 mT configuration",
    source: "https://www.ti.com/lit/ds/symlink/tmag5170.pdf",
  },
  "tad2141": {
    name: "TDK TAD2141",
    technology: "TMR angle sensor",
    range: 80,
    minField: 20,
    detail: "360° digital angle · 20–80 mT normal operating range",
    source: "https://product.tdk.com/en/system/files/dam/doc/product/sensor/angle/tmr-angle/data_sheet/ds_sensor_tmr-angle_tad2141_en.pdf",
  },
  "generic-hall": {
    name: "Generic 2-axis Hall",
    technology: "Analog Hall effect",
    range: 50,
    sensitivity: 30,
    detail: "1.65 V zero point · 30 mV/mT · 3.3 V supply",
  },
  "generic-tmr": {
    name: "Generic TMR bridge",
    technology: "Analog TMR",
    range: 50,
    detail: "Idealized X/Y bridge pair for early geometry studies",
  },
} as const;

const initialMagnets: Magnet[] = [
  {
    id: "magnet-1",
    name: "Rotor magnet A",
    shape: "cylinder",
    position: [-4, 0, 0],
    rotation: [0, 90, 0],
    dimensions: [5, 3],
    remanence: 1200,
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
    remanence: 1200,
    polarity: 1,
    visible: true,
  },
];

const initialSensors: Sensor[] = [
  { id: "sensor-1", name: "Sensor probe 1", position: [0, 0, -4], rotation: [0, 0, 0], model: "tmag5170-a1" },
];

const round = (value: number, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : "—";
const magnitude = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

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
  return (
    <group position={sensor.position.map((v) => v * scale) as Vec3} rotation={rotation} onClick={(event) => { event.stopPropagation(); onSelect(); }}>
      <mesh>
        <boxGeometry args={[0.0032, 0.0032, 0.0007]} />
        <meshStandardMaterial color={selected ? "#167a5a" : "#212d29"} roughness={0.65} />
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
  return (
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
      <OrbitControls makeDefault enableDamping dampingFactor={0.08} />
    </Canvas>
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
  const sensorModel = SENSOR_MODELS[(activeSensor?.model ?? "tmag5170-a1") as keyof typeof SENSOR_MODELS];

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const response = await fetch(`${API}/api/simulate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ magnets, sensors, plane, plane_offset: planeOffset, span: 28, resolution: 13, field_lines: showLines }),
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
      remanence: 1200,
      polarity: 1,
      visible: true,
    };
    setMagnets((items) => [...items, next]);
    setSelectedId(id);
  };

  const duplicate = () => {
    if (!selected) return;
    const id = `magnet-${Date.now()}`;
    const copy = { ...selected, id, name: `${selected.name} copy`, position: selected.position.map((v, i) => v + (i === 0 ? 2 : 0)) as Vec3 };
    setMagnets((items) => [...items, copy]);
    setSelectedId(id);
  };

  const exportProject = () => {
    const blob = new Blob([JSON.stringify({ version: 2, magnets, sensors, view: { plane, planeOffset } }, null, 2)], { type: "application/json" });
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
      setMagnets(project.magnets);
      setSensors(importedSensors);
      setPlane(project.view?.plane ?? "xy");
      setPlaneOffset(project.view?.planeOffset ?? 0);
      setSelectedId(project.magnets[0]?.id ?? "");
    } catch { setError("That file is not a valid FluxLab project."); }
    event.target.value = "";
  };

  const b = activeSensor ? simulation?.sensor_fields[activeSensor.id]?.local ?? [0, 0, 0] : [0, 0, 0];
  const bMag = magnitude(b as Vec3);
  const angle = (Math.atan2(b[1], b[0]) * 180 / Math.PI + 360) % 360;
  let outputValue = round(angle, 2);
  let outputUnit = "degrees";
  let outputLabel = "XY field angle";
  if (activeSensor?.model === "tmag5170-a1") {
    const range = 100;
    const code = Math.round(Math.max(0, Math.min(4095, (b[0] / range + 1) * 2047.5)));
    outputValue = String(code);
    outputUnit = "ADC counts (X)";
    outputLabel = Math.abs(b[0]) > range ? "Range exceeded" : "12-bit conversion";
  } else if (activeSensor?.model === "generic-hall") {
    outputValue = round(Math.max(.05, Math.min(3.25, 1.65 + b[0] * .03)), 3);
    outputUnit = "V on X";
    outputLabel = "Analog Hall output";
  } else if (activeSensor?.model === "generic-tmr") {
    outputValue = round(Math.max(-1, Math.min(1, b[0] / 50)) * 100, 2);
    outputUnit = "mV/V bridge";
    outputLabel = "Idealized TMR bridge";
  } else if (activeSensor?.model === "tad2141" && (bMag < 20 || bMag > 80)) {
    outputLabel = "Outside 20–80 mT normal range";
  }
  if (!activeSensor) {
    outputValue = "—";
    outputUnit = "";
    outputLabel = "No sensor probe";
  }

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
                <span><div className="object-name">{magnet.name}</div><div className="object-meta">{magnet.shape} · {magnet.remanence} mT</div></span>
                <span className="visible-dot" style={{ opacity: magnet.visible ? 1 : .18 }} />
              </button>
            ))}
            {sensors.map((item) => {
              const model = SENSOR_MODELS[item.model as keyof typeof SENSOR_MODELS];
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
            <p className="hint">Permanent magnets in air, quasi-static motion, and ideal rigid magnetization. Steel, shielding, saturation, and demagnetization require an FEM solver.</p>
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
            </div>
            <div className="sensor-output">
              <div className="section-head"><span className="section-title">{outputLabel}</span><span className="hint">{activeSensor ? `${activeSensor.name} · ${sensorModel.name}` : "Add a sensor to measure"}</span></div>
              <div className="output-main"><strong>{outputValue}</strong><span>{outputUnit}</span></div>
              <div className="xy-track" aria-label={activeSensor ? `XY field angle ${round(angle, 2)} degrees` : "No sensor probe"}>
                <div className="xy-vector" style={{ width: activeSensor ? `${Math.min(47, bMag / Math.max(1, sensorModel.range) * 47)}%` : "0%", transform: `rotate(${-angle}deg)` }} />
              </div>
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
                <TripleInput label="Position" value={selected.position} unit="mm" onChange={(position) => updateMagnet(selected.id, { position })} />
                <TripleInput label="Rotation" value={selected.rotation} unit="°" onChange={(rotation) => updateMagnet(selected.id, { rotation })} />
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Geometry</div>
                <div className="field-row">
                  {selected.shape === "cylinder" ? ["Diameter", "Height"].map((label, i) => <div className="field" key={label}><label>{label}</label><div className="field-unit"><input type="number" min=".1" step=".5" value={selected.dimensions[i]} onChange={(e) => { const dimensions = [...selected.dimensions]; dimensions[i] = Number(e.target.value); updateMagnet(selected.id, { dimensions }); }} /><span>mm</span></div></div>) : ["X", "Y", "Z"].map((label, i) => <div className="field" key={label}><label>{label}</label><div className="field-unit"><input type="number" min=".1" step=".5" value={selected.dimensions[i]} onChange={(e) => { const dimensions = [...selected.dimensions]; dimensions[i] = Number(e.target.value); updateMagnet(selected.id, { dimensions }); }} /><span>mm</span></div></div>)}
                </div>
                <div className="range-row"><div className="range-head"><span>Remanence</span><strong>{selected.remanence} mT</strong></div><input type="range" min="100" max="1500" step="10" value={selected.remanence} onChange={(e) => updateMagnet(selected.id, { remanence: Number(e.target.value) })} /></div>
                <label className="object-card" style={{ gridTemplateColumns: "auto 1fr", cursor: "pointer" }}><input type="checkbox" checked={selected.visible} onChange={(e) => updateMagnet(selected.id, { visible: e.target.checked })} /><span className="object-name">Visible and active</span></label>
                <button className="secondary-btn danger-btn" style={{ width: "100%", marginTop: 8 }} onClick={() => { setMagnets((items) => items.filter((m) => m.id !== selected.id)); setSelectedId(""); }}>Delete magnet</button>
              </section>
            </>
          ) : selectedSensor ? (
            <>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 10 }}>Sensor model</div>
                <div className="field" style={{ marginBottom: 9 }}><label>Name</label><input value={selectedSensor.name} onChange={(e) => updateSensor(selectedSensor.id, { name: e.target.value })} /></div>
                <div className="field"><label>Part or abstraction</label><select value={selectedSensor.model} onChange={(e) => updateSensor(selectedSensor.id, { model: e.target.value })}>{Object.entries(SENSOR_MODELS).map(([id, model]) => <option key={id} value={id}>{model.name}</option>)}</select></div>
                <div style={{ marginTop: 10 }}><div className="object-name">{sensorModel.technology}</div><div className="object-meta" style={{ marginTop: 4 }}>{sensorModel.detail}</div></div>
                {"source" in sensorModel && <div style={{ marginTop: 8 }}><a className="datasheet-link" href={sensorModel.source} target="_blank" rel="noreferrer">Open source datasheet ↗</a></div>}
              </section>
              <section className="side-section">
                <TripleInput label="Sensor position" value={selectedSensor.position} unit="mm" onChange={(position) => updateSensor(selectedSensor.id, { position })} />
                <TripleInput label="Sensor rotation" value={selectedSensor.rotation} unit="°" onChange={(rotation) => updateSensor(selectedSensor.id, { rotation })} />
              </section>
              <section className="side-section">
                <div className="section-title" style={{ marginBottom: 8 }}>Interpretation</div>
                <p className="hint">The sensor reads the combined field in its local X/Y/Z frame. Rotation changes which portion of the global field each sensitive axis measures.</p>
                {selectedSensor.model === "tad2141" && <p className="hint">The displayed angle is an ideal atan2 result. The part-level ±0.2° lifetime specification is not injected as random error.</p>}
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
