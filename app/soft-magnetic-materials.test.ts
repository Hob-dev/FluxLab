import assert from "node:assert/strict";
import test from "node:test";
import {
  applySoftMaterial,
  CUSTOM_SOFT_MATERIAL_ID,
  normalizeSoftBody,
  normalizeProjectSoftBodies,
  SOFT_MAGNETIC_MATERIALS,
} from "./soft-magnetic-materials.ts";

test("soft material catalog contains the six sourced launch grades", () => {
  assert.deepEqual(SOFT_MAGNETIC_MATERIALS.map((material) => material.id), [
    "cartech-electrical-iron",
    "cartech-430fr",
    "cartech-silicon-core-b-fm",
    "cartech-hiperco-50",
    "cartech-hymu-80",
    "tdk-n87",
  ]);
  for (const material of SOFT_MAGNETIC_MATERIALS) {
    assert.ok(material.relativePermeability >= 1);
    assert.ok(material.saturationReferenceT > 0);
    assert.match(material.sourceUrl, /^https:\/\//);
  }
});

test("preset selection snapshots sourced values onto the body", () => {
  const initial = normalizeSoftBody({ materialId: "cartech-430fr" });
  const next = applySoftMaterial(initial, "tdk-n87");
  assert.equal(next.materialId, "tdk-n87");
  assert.equal(next.relativePermeability, 2200);
  assert.equal(next.saturationReferenceT, 0.49);
});

test("custom material normalization preserves finite scalar values", () => {
  const body = normalizeSoftBody({
    materialId: CUSTOM_SOFT_MATERIAL_ID,
    relativePermeability: 1350,
    saturationReferenceT: 1.7,
    coercivityAm: 95,
    dimensions: [15, 10, 0.7],
  });
  assert.equal(body.materialId, CUSTOM_SOFT_MATERIAL_ID);
  assert.equal(body.relativePermeability, 1350);
  assert.deepEqual(body.dimensions, [15, 10, 0.7]);
});

test("project versions without softBodies migrate to an empty collection", () => {
  assert.deepEqual(normalizeProjectSoftBodies({}), []);
  assert.equal(normalizeProjectSoftBodies({ softBodies: [{ materialId: "tdk-n87" }] })[0].materialId, "tdk-n87");
});
