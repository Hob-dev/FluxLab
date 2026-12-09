import assert from "node:assert/strict";
import test from "node:test";
import {
  applySoftMaterial,
  CUSTOM_SOFT_MATERIAL_ID,
  normalizeSoftBody,
  normalizeProjectSoftBodies,
  SOFT_MAGNETIC_MATERIALS,
} from "./soft-magnetic-materials.ts";

test("soft material catalog retains the six launch grades and explicit AISI 1008 screening model", () => {
  assert.deepEqual(SOFT_MAGNETIC_MATERIALS.map((material) => material.id), [
    "cartech-electrical-iron",
    "cartech-430fr",
    "cartech-silicon-core-b-fm",
    "cartech-hiperco-50",
    "cartech-hymu-80",
    "tdk-n87",
    "aisi-1008-linear-screening",
  ]);
  for (const material of SOFT_MAGNETIC_MATERIALS) {
    assert.ok(material.relativePermeability >= 1);
    assert.ok(material.saturationReferenceT > 0);
    assert.match(material.sourceUrl, /^https:\/\//);
  }
});

test("AISI 1008 screening permeability is derived from the documented source curve, not a fitted force", () => {
  const material = SOFT_MAGNETIC_MATERIALS.find((item) => item.id === "aisi-1008-linear-screening")!;
  const normalizedB = 1 / 1.17;
  const expected = 1 + (200 - 1 + 8100 * normalizedB) / (1 + 2.59 * normalizedB + normalizedB ** 10);
  assert.equal(material.relativePermeability, expected);
  assert.equal(material.saturationReferenceT, 1.6);
  assert.match(material.limitations, /NOT certified saturation/);
  assert.match(material.limitations, /unknown\/unused placeholder/);
  const body = applySoftMaterial(normalizeSoftBody({}), material.id);
  assert.equal(normalizeSoftBody(body).relativePermeability, expected);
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
