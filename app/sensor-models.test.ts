import assert from "node:assert/strict";
import test from "node:test";

import { calculateTad2141, calculateTmag5170, SENSOR_MODELS } from "./sensor-models.ts";

test("TMAG5170 uses the datasheet Hall-center offset in local axes", () => {
  assert.deepEqual(SENSOR_MODELS["tmag5170-a1"].sensingOffsetMm, [-0.27, -0.04, 0.23]);
});

test("TMAG5170 returns signed fast-mode codes and a two's-complement register", () => {
  const result = calculateTmag5170([25, -50, 60], 50);

  assert.equal(result.axes[0].code12, 1024);
  assert.equal(result.axes[0].register, 16384);
  assert.equal(result.axes[0].hex, "0x4000");
  assert.equal(result.axes[1].code12, -2048);
  assert.equal(result.axes[1].hex, "0x8000");
  assert.equal(result.axes[2].code12, 2047);
  assert.equal(result.axes[2].hex, "0x7FF0");
  assert.equal(result.axes[2].saturated, true);
});

test("TMAG5170 applies the selected full-scale range", () => {
  assert.equal(calculateTmag5170([12.5, 0, 0], 25).axes[0].code12, 1024);
  assert.equal(calculateTmag5170([50, 0, 0], 100).axes[0].code12, 1024);
});

test("TAD2141 encodes XY angle and classifies datasheet field regions", () => {
  const normal = calculateTad2141([0, 20, 0]);
  assert.equal(normal.angleDeg, 90);
  assert.equal(normal.encoderCode, 1024);
  assert.equal(normal.fieldState, "normal");
  assert.equal(normal.accuracyDeg, 0.2);

  const extended = calculateTad2141([100, 0, 0.5]);
  assert.equal(extended.fieldState, "extended");
  assert.equal(extended.accuracyDeg, 0.7);
  assert.equal(extended.verticalQualified, false);

  const magnetLoss = calculateTad2141([0, 0, 0]);
  assert.equal(magnetLoss.fieldState, "magnet-loss");
  assert.equal(magnetLoss.angleDeg, 0);
  assert.equal(magnetLoss.angleValid, false);
  assert.equal(calculateTad2141([201, 0, 0]).fieldState, "absolute-max");
});
