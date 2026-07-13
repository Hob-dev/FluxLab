import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateDrv5055,
  calculateTad2141,
  calculateTas8240,
  calculateTmag5231,
  calculateTmag5253,
  calculateTmag5170,
  normalizeHallRange,
  normalizeSensorModel,
  SENSOR_MODELS,
} from "./sensor-models.ts";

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

test("TMAG5253 uses its selected BA sensitivity and only local Bz", () => {
  const result = calculateTmag5253([500, -500, 40], 40);

  assert.ok(Math.abs(result.outputV - 2.85) < 1e-12);
  assert.equal(result.sensitivityMvPerMt, 30);
  assert.equal(result.saturated, false);
  assert.equal(calculateTmag5253([0, 0, 81], 80).saturated, true);
});

test("DRV5055 A3 models its 5 V ratiometric Z-axis transfer", () => {
  const result = calculateDrv5055([20, 20, 20], 85);

  assert.equal(result.outputV, 3);
  assert.equal(result.quiescentV, 2.5);
  assert.equal(result.sensitivityMvPerMt, 25);
});

test("TMAG5231 A1C preserves switch state inside the hysteresis band", () => {
  const operated = calculateTmag5231([0, 0, 2], false);
  const held = calculateTmag5231([0, 0, 1.5], operated.active);
  const released = calculateTmag5231([0, 0, 1], held.active);

  assert.equal(operated.active, true);
  assert.equal(held.active, true);
  assert.equal(released.active, false);
  assert.equal(operated.outputV, 0.1);
});

test("TAS8240 exposes both physical sensing sites and four bridge outputs", () => {
  assert.deepEqual(SENSOR_MODELS["tas8240-baaa"].sensingOffsetsMm, [[-0.425, 0, 0.27], [0.425, 0, 0.27]]);

  const result = calculateTas8240([20, 20, 0], [[20, 0, 0], [0, 20, 0]]);

  assert.equal(result.fieldState, "normal");
  assert.equal(result.angleDeg, 45);
  assert.equal(result.channels.length, 4);
  assert.equal(result.channels[0].site, 1);
  assert.equal(result.channels[2].site, 2);
  assert.equal(result.channels[0].signal, "cos");
  assert.equal(result.channels[1].signal, "sin");
  assert.equal(result.channels[0].outputV, 3.25);
  assert.equal(result.channels[3].outputV, 3.25);
});

test("sensor project migration recognizes new models and restores valid default ranges", () => {
  assert.equal(normalizeSensorModel("tmag5253"), "tmag5253");
  assert.equal(normalizeSensorModel("tas8240-baaa"), "tas8240-baaa");
  assert.equal(normalizeHallRange("tmag5253", 40), 40);
  assert.equal(normalizeHallRange("tmag5253", 50), 80);
  assert.equal(normalizeHallRange("drv5055-a3", 50), 85);
});
