"use client";
import { useState } from "react";
import { loadCsv, type LoadRow } from "./motion-load";

/** Deliberately plot measured samples only; no fitted/interpolated force law. */
export function MotionLoadResults({rows, frame, onFrame}: {rows: LoadRow[]; frame: number; onFrame: (n: number) => void}) {
  const [domain, setDomain] = useState("angle");
  const [quantity, setQuantity] = useState("restoring");
  const current = rows[frame-1];
  if (!current) return null;
  const hasAngle = rows.some(r => r.phase !== "seating" && r.angle !== null && Math.abs(r.angle)>1e-8);
  const hasRestoring = rows.some(r => r.restoring !== null);
  const angle = hasAngle && domain === "angle";
  const restoring = hasRestoring && quantity === "restoring";
  const pts = rows.flatMap(r => {
    const x = angle ? r.angle : r.progress*100;
    const y = restoring ? r.restoring : r.load.axis_torque_nmm;
    return x === null || y === null || (angle && r.phase === "seating") ? [] : [{x,y,n:r.frame}];
  });
  const minX = Math.min(...pts.map(p=>p.x)), maxX = Math.max(...pts.map(p=>p.x));
  const minY = Math.min(0,...pts.map(p=>p.y)), maxY = Math.max(0,...pts.map(p=>p.y));
  const X = (v:number)=>8+204*(v-minX)/(maxX-minX || 1);
  const Y = (v:number)=>83-75*(v-minY)/(maxY-minY || 1);
  const badFrames = rows.filter(r => /outside|near_limit|extrapolation/.test(r.validity));
  const fmt = (v:number) => Number(v.toPrecision(4)).toString();
  const selected = pts.find(p=>p.n===frame);
  function download() {
    const url = URL.createObjectURL(new Blob([loadCsv(rows)], {type:"text/csv;charset=utf-8"}));
    const a = document.createElement("a");
    a.href=url; a.download="fluxlab-motion-load.csv"; a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <div className="motion-load-results">
    <strong>Magnetic torque · N·mm</strong>
    <div className="field"><label>Plot against <select aria-label="Torque horizontal axis" value={angle?"angle":"progress"} onChange={e=>setDomain(e.target.value)}>
      <option value="progress">Motion progress (%)</option>{hasAngle && <option value="angle">{rows[0].phase==="motion" ? "Rotation about axis" : "Signed hinge angle"} (°)</option>}
    </select></label></div>
    <div className="field"><label>Show <select aria-label="Torque quantity" value={restoring?"restoring":"signed"} onChange={e=>setQuantity(e.target.value)}>
      <option value="signed">Torque along +axis</option>{hasRestoring && <option value="restoring">Restoring torque</option>}
    </select></label></div>
    <svg viewBox="0 0 220 92" width="100%" role="img" aria-label="Magnetic torque curve for the prepared poses">
      <line x1="8" x2="212" y1={Y(0)} y2={Y(0)} stroke="currentColor" opacity=".35"/>
      <polyline points={pts.map(p=>X(p.x)+","+Y(p.y)).join(" ")} stroke="currentColor" strokeWidth="1.8" fill="none"/>
      {selected && <circle cx={X(selected.x)} cy={Y(selected.y)} r="3.5" fill="currentColor"/>}
    </svg>
    <p className="hint">X: {fmt(minX)} to {fmt(maxX)} {angle?"°":"%"} · Y: {fmt(minY)} to {fmt(maxY)} N·mm. {rows.some(r=>r.phase==="seating") && "Angle plots exclude the seating slide."}</p>
    <div>Frame {frame} · {current.phase}{current.angle !== null ? " · "+fmt(current.angle)+"°" : ""}</div>
    <div>Axis torque: {fmt(current.load.axis_torque_nmm)} N·mm</div>
    {hasRestoring && <div>Restoring: {current.restoring === null ? "— (translation)" : fmt(current.restoring)+" N·mm"}</div>}
    <div>Force XYZ (N): {current.load.force_n.map(fmt).join(", ")}</div>
    <div>Pivot torque XYZ (N·mm): {current.load.pivot_torque_nmm.map(fmt).join(", ")}</div>
    <p className="hint">{current.load.method === "fem_air_stress" ? "CPU FEM · steel and other magnets · torque mesh convergence not established." : "Permanent magnets · volume integration."}
      {hasRestoring && " Positive restoring torque opposes the prescribed rotation."}</p>
    {badFrames.length>0 && <p role="note" className="hint">Material warning in {badFrames.length}/{rows.length} frames.
      {" "}<button className="icon-btn" onClick={()=>onFrame(badFrames[0].frame)}>View first warning</button></p>}
    <button className="secondary-btn" onClick={download}>Export all load samples (CSV)</button>
  </div>;
}
