import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_MATERIAL_SETTINGS,
  getGrade,
  MAGNET_MATERIALS,
  materialRemanence,
  normalizeMaterialSettings,
  remanenceAt20C,
  remanenceAtTemperature,
} from "./magnet-materials.ts";

test("catalog contains every requested material family and usable grades", () => {
  assert.deepEqual(
    MAGNET_MATERIALS.map((material) => material.id),
    ["ndfeb-sintered", "smco", "ndfeb-bonded", "alnico", "ceramic", "rubber"],
  );
  for (const material of MAGNET_MATERIALS) {
    assert.ok(material.grades.length > 1, `${material.label} needs multiple grades`);
    for (const grade of material.grades) {
      assert.ok(grade.remanenceMt[0] > 0);
      assert.ok(grade.remanenceMt[1] >= grade.remanenceMt[0]);
      assert.ok(grade.coercivityKaM[0] > 0);
      assert.ok(grade.intrinsicCoercivityKaM[0] > 0);
      assert.ok(grade.sourceUrl.startsWith("https://"));
    }
  }
});

test("low, average, and high select the N35 manufacturer remanence range", () => {
  const grade = getGrade("ndfeb-sintered", "N35")!;
  assert.equal(remanenceAt20C(grade, "low"), 1170);
  assert.equal(remanenceAt20C(grade, "average"), 1195);
  assert.equal(remanenceAt20C(grade, "high"), 1220);
});

test("the reversible temperature coefficient changes simulated remanence", () => {
  const grade = getGrade("ndfeb-sintered", "N35")!;
  assert.equal(remanenceAtTemperature(grade, "average", 20), 1195);
  assert.equal(remanenceAtTemperature(grade, "average", 80), 1108.96);
});

test("23 C typical rubber data is normalized to the 20 C baseline", () => {
  const grade = getGrade("rubber", "PLASTIFORM-1530")!;
  assert.ok(Math.abs(remanenceAt20C(grade, "average") - 246.478873) < 0.00001);
  assert.ok(Math.abs(remanenceAtTemperature(grade, "average", 23) - 245) < 0.00001);
});

test("material settings normalize invalid grades and preserve legacy custom remanence", () => {
  assert.deepEqual(normalizeMaterialSettings({ materialId: "smco", gradeId: "missing" }), {
    materialId: "smco",
    gradeId: "S-18",
    remanenceBand: "average",
    temperatureC: 20,
  });
  const custom = normalizeMaterialSettings({});
  assert.equal(materialRemanence(custom, 873), 873);
  assert.equal(materialRemanence(DEFAULT_MATERIAL_SETTINGS), 1195);
});

