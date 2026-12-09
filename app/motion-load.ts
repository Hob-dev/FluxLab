import { hingePhases } from "./motion-simulation.ts";
import type { HingeMotion, SceneTransforms } from "./motion-simulation.ts";
import type { Vec3 } from "./reference-benchmarks.ts";

export type LoadSettings = {
  target: string; reference: "auto" | "world" | "center"; pivot: Vec3; axis: Vec3; isolate: boolean;
};
export const defaultLoadSettings = (): LoadSettings => ({
  target: "", reference: "auto", pivot: [0,0,0], axis: [0,0,1], isolate: false,
});
export type LoadRequest = { target_id: string; axis: Vec3; pivot_mm: Vec3 | null };
export type LoadSample = {
  target_id: string; force_n: Vec3; center_mm: Vec3; pivot_mm: Vec3; axis: Vec3;
  centroid_torque_nmm: Vec3; pivot_torque_nmm: Vec3; axis_torque_nmm: number;
  method: "permanent_volume" | "fem_air_stress";
};
export type LoadRow = { frame: number; progress: number; angle: number | null;
  restoring: number | null; phase: "rotation" | "seating" | "motion"; load: LoadSample; validity: string };

export function frameLoad(settings: LoadSettings, hinge: HingeMotion | undefined, frame: number, count: number) {
  const progress = (frame-1)/(count-1);
  const auto = settings.reference === "auto" && hinge;
  const phase = hinge ? hingePhases(hinge, progress) : null;
  const request: LoadRequest = {
    target_id: settings.target, axis: auto ? auto.axis : settings.axis,
    pivot_mm: auto ? auto.pivot.map((v,i) => v+(auto.seatingTranslation?.[i] ?? 0)*phase!.seating) as Vec3 :
      settings.reference === "world" ? settings.pivot : null,
  };
  if (Math.hypot(...request.axis) < 1e-12) throw new Error("Set a nonzero torque axis.");
  return { request, progress, angle: phase?.angle ?? null,
    phase: phase ? phase.seating > 0 ? "seating" as const : "rotation" as const : "motion" as const,
    restoringSign: auto && !phase!.seating && auto.angleDeg !== 0 ? -Math.sign(auto.angleDeg) : null };
}

// Keep structural members of the same saved joint with their magnet. All
// other bodies stay visible/active at START; no project targets are mutated.
export function studyTargets(settings: LoadSettings, targets: SceneTransforms): SceneTransforms {
  if (!settings.target || !settings.isolate) return targets;
  const hinge = targets[settings.target]?.hinge;
  const near = (a: number[], b: number[]) => a.every((v,i) => Math.abs(v-b[i]) < 1e-8);
  return Object.fromEntries(Object.entries(targets).filter(([id,t]) => id === settings.target ||
    (hinge && t.hinge && near(hinge.pivot,t.hinge.pivot) && near(hinge.axis,t.hinge.axis) &&
     near([hinge.angleDeg],[t.hinge.angleDeg]) && near(hinge.seatingTranslation ?? [0,0,0],t.hinge.seatingTranslation ?? [0,0,0]))));
}

export function loadCsv(rows: LoadRow[]) {
  const vector = (label: string, unit: string) => ["x","y","z"].map(axis => label+"_"+axis+unit);
  const header = ["frame","travel_percent","phase","rotation_from_start_deg","target_id",...vector("center","_mm"),...vector("pivot","_mm"),
    ...vector("axis",""),...vector("force","_N"),...vector("centroid_torque","_Nmm"),...vector("pivot_torque","_Nmm"),
    "axis_torque_Nmm","restoring_torque_Nmm","method","validity"];
  const quote = (v: unknown) => '"'+String(v ?? "").replaceAll('"','""')+'"';
  return [header, ...rows.map(r => [r.frame,r.progress*100,r.phase,r.angle,r.load.target_id,...r.load.center_mm,...r.load.pivot_mm,
    ...r.load.axis,...r.load.force_n,...r.load.centroid_torque_nmm,...r.load.pivot_torque_nmm,r.load.axis_torque_nmm,
    r.restoring,r.load.method,r.validity])].map(row => row.map(quote).join(",")).join("\r\n");
}

// Unwrap general single-axis poses in frame order, not async completion order.
// Never present a partial multi-axis trajectory as one physical joint angle.
export function continuousLoadAngles(rows: LoadRow[]) {
  if (!rows.length || rows[0].phase !== "motion") return rows;
  if (rows.some(r=>r.angle===null)) return rows.map(r=>({...r,angle:null}));
  let previous = 0;
  return rows.map(r=>{
    let angle=r.angle!;
    while (angle-previous>180) angle-=360;
    while (angle-previous< -180) angle+=360;
    previous=angle;
    return {...r,angle};
  });
}
