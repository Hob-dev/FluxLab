import assert from "node:assert/strict";
import test from "node:test";
import { createSceneHistory, recordSceneHistory, undoSceneHistory, redoSceneHistory, SCENE_HISTORY_LIMIT } from "./scene-history.ts";
import type { SceneHistorySnapshot } from "./scene-history.ts";
import { softBodyFromMaterial, DEFAULT_SOFT_MATERIAL } from "./soft-magnetic-materials.ts";
import { parseCadImportResponse, updateCadBody } from "./cad-assembly.ts";

const scene = (): SceneHistorySnapshot => ({
  magnets: [{ id: "m", name: "Magnet", shape: "cylinder", position: [0, 0, 0], rotation: [0, 0, 0], dimensions: [2, 1.5], remanence: 1195, materialId: "custom", gradeId: "custom", remanenceBand: "average", temperatureC: 20, polarity: 1, visible: true }],
  softBodies: [softBodyFromMaterial(DEFAULT_SOFT_MATERIAL, { id: "p" })],
  cadAssemblies: [],
  sensors: [{ id: "s", name: "Sensor", position: [0, 0, -2], rotation: [0, 0, 0], model: "drv5055-a3", hallRange: 50 }],
  motionTargets: { m: { position: [1, 0, 0], rotation: [0, 0, 12.5], hinge: { kind: "hinge", pivot: [0, 1, 0], axis: [0, 0, 1], angleDeg: 12.5, seatingTranslation: [0.3, 0, -0.06] } } },
  motionSteps: 20, selectedId: "m", motionEndpoint: "start",
});

test("scene undo/redo exactly restores object properties, motion endpoints and hinge metadata", () => {
  const start = scene();
  const next: SceneHistorySnapshot = {
    ...start,
    magnets: start.magnets.map((m) => ({ ...m, position: [3, 0, 0], visible: false, remanence: 1200 })),
    softBodies: start.softBodies.map((p) => ({ ...p, rotation: [0, 90, 0] })),
    sensors: start.sensors.map((s) => ({ ...s, position: [0, 1, -2] })),
    motionSteps: 25,
    motionTargets: { m: { position: [5, 0, 0], rotation: [0, 0, 20] } },
    motionEndpoint: "end",
  };
  const edited = recordSceneHistory(createSceneHistory(start), next);
  const undone = undoSceneHistory(edited);
  assert.equal(undone.present, start);
  assert.equal(redoSceneHistory(undone).present, next);
  assert.deepEqual(undone.present.motionTargets.m.hinge?.seatingTranslation, [0.3, 0, -0.06]);
});

test("a continuous gizmo drag is one edit, including a no-op drag", () => {
  const start = scene();
  let history = createSceneHistory(start);
  for (let x = 1; x < 100; x++) {
    history = recordSceneHistory(history, { ...start, magnets: [{ ...start.magnets[0], position: [x, 0, 0] }] }, true);
  }
  assert.equal(history.past.length, 0);
  const final: SceneHistorySnapshot = { ...start, magnets: [{ ...start.magnets[0], position: [100, 0, 0] }] };
  history = recordSceneHistory(history, final);
  assert.equal(history.past.length, 1);
  assert.equal(undoSceneHistory(history).present, start);
  assert.equal(redoSceneHistory(undoSceneHistory(history)).present, final);
  assert.equal(recordSceneHistory(createSceneHistory(start), structuredClone(start)).past.length, 0);
});

test("selection and pose switches do not create edits or erase redo", () => {
  const start = scene();
  const edited = recordSceneHistory(createSceneHistory(start), { ...start, motionSteps: 21 });
  const undone = undoSceneHistory(edited);
  const selected = recordSceneHistory(undone, { ...undone.present, selectedId: "s", motionEndpoint: "end" });
  assert.equal(selected.past.length, 0);
  assert.equal(selected.future.length, 1);
  assert.equal(redoSceneHistory(selected).present.motionSteps, 21);
});

test("a new edit after undo clears only the redo branch", () => {
  const start = scene();
  let history = recordSceneHistory(createSceneHistory(start), { ...start, motionSteps: 21 });
  history = undoSceneHistory(history);
  history = recordSceneHistory(history, { ...start, motionSteps: 22 });
  assert.equal(history.future.length, 0);
  assert.equal(undoSceneHistory(history).present, start);
});

test("add/delete undo restores identities and motion targets atomically", () => {
  const start = scene();
  const removed: SceneHistorySnapshot = { ...start, magnets: [], motionTargets: {}, selectedId: "" };
  const undone = undoSceneHistory(recordSceneHistory(createSceneHistory(start), removed));
  assert.equal(undone.present.magnets[0].id, "m");
  assert.equal(undone.present.motionTargets, start.motionTargets);
  assert.equal(redoSceneHistory(undone).present, removed);
});

test("history is bounded and a new project releases the old history", () => {
  const start = scene();
  let history = createSceneHistory(start);
  for (let i = 1; i <= 80; i++) history = recordSceneHistory(history, { ...start, motionSteps: 20 + i });
  assert.equal(history.past.length, SCENE_HISTORY_LIMIT);
  for (let i = 0; i < SCENE_HISTORY_LIMIT; i++) history = undoSceneHistory(history);
  assert.equal(history.present.motionSteps, 50);
  assert.equal(history.future.length, SCENE_HISTORY_LIMIT);
  assert.equal(undoSceneHistory(history), history);
  const replacement = createSceneHistory(scene());
  assert.equal(replacement.past.length, 0);
  assert.equal(replacement.future.length, 0);
});

test("CAD transform history shares geometry and restores transforms without mesh copies", () => {
  const vertices = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const physics = { vertices, tetrahedra: [[0, 1, 2, 3]], cell_count: 1 };
  const bounds = { minimum: [0, 0, 0], maximum: [1, 1, 1], dimensions: [1, 1, 1] };
  const assembly = parseCadImportResponse({
    file_name: "fixture.step", format: "step", unit: "mm", sha256: "a".repeat(64), mesher: "test", bounds_mm: bounds, warnings: [],
    bodies: [{ source_id: "body", name: "Steel", position: [0, 0, 0], rotation: [0, 0, 0], bounds_mm: bounds, volume_mm3: 1 / 6, color_rgba: [100, 100, 100, 255],
      surface_mesh: { vertices, triangles: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]] }, physics_meshes: { preview: physics, refined: physics },
      diagnostics: { closed: true, open_edge_count: 0, triangle_count: 4, preview_cell_count: 1, refined_cell_count: 1 },
    }],
  });
  const start = { ...scene(), cadAssemblies: [assembly] };
  const body = assembly.bodies[0];
  const edited: SceneHistorySnapshot = { ...start, cadAssemblies: updateCadBody(start.cadAssemblies, body.id, { position: [0, 0, 3.7] }) };
  const history = recordSceneHistory(createSceneHistory(start), edited);
  assert.equal(history.present.cadAssemblies[0].bodies[0].surfaceMesh, body.surfaceMesh);
  assert.equal(history.present.cadAssemblies[0].bodies[0].physicsMeshes, body.physicsMeshes);
  assert.deepEqual(undoSceneHistory(history).present.cadAssemblies[0].bodies[0].position, [0, 0, 0]);
  assert.deepEqual(redoSceneHistory(undoSceneHistory(history)).present.cadAssemblies[0].bodies[0].position, [0, 0, 3.7]);
});
