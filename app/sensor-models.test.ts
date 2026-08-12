import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateCt130,
  calculateDrv5055,
  calculateTad2141,
  calculateTas8240,
  calculateTmag5133,
  calculateTmag5134,
  calculateTmag5231,
  calculateTmag5253,
  calculateTmag5170,
  calculateTmr2584,
  defaultSensorPackageVariant,
  getSensorSensitiveAxes,
  normalizeDrv5055Supply,
  normalizeHallRange,
  normalizeSensorPackageVariant,
  normalizeTmag5170Ranges,
  normalizeSensorModel,
  resolveSensorDefinition,
  SENSOR_MODELS,
} from "./sensor-models.ts";

test("sensor models expose the local axes used by their transfer functions", () => {
  assert.deepEqual(getSensorSensitiveAxes("tmag5170-a1"), ["x", "y", "z"]);
  assert.deepEqual(getSensorSensitiveAxes("drv5055-a3"), ["z"]);
  assert.deepEqual(getSensorSensitiveAxes("tmag5133-d5d"), ["x"]);
  assert.deepEqual(getSensorSensitiveAxes("tad2141"), ["x", "y"]);
  assert.deepEqual(getSensorSensitiveAxes("tas8240-baaa"), ["x", "y"]);
});

test("TMAG5170 uses the datasheet Hall-center offset in local axes", () => {
  assert.deepEqual(SENSOR_MODELS["tmag5170-a1"].sensingOffsetMm, [-0.27, -0.04, 0.23]);
});

test("DRV5055 resolves its datasheet SOT-23 and TO-92 package geometry", () => {
  const sot23 = resolveSensorDefinition("drv5055-a3", undefined);
  const to92 = resolveSensorDefinition("drv5055-a3", "lpg-to92");

  assert.equal(defaultSensorPackageVariant("drv5055-a3"), "dbz-sot23");
  assert.equal(sot23.packageName, "DBZ SOT-23-3");
  assert.deepEqual(sot23.sensingOffsetMm, [0, 0, -0.09]);
  assert.equal(to92.packageName, "LPG TO-92-3");
  assert.equal(to92.partNumber, "DRV5055A3QLPG");
  assert.deepEqual(to92.bodyMm, [4, 3.15, 1.62]);
  assert.deepEqual(to92.sensingOffsetMm, [0, 0.035, 0.22]);
  assert.equal(to92.leadPitchMm, 1.27);
  assert.deepEqual(to92.leadLengthRangeMm, [15.1, 15.5]);
  assert.equal(normalizeSensorPackageVariant("drv5055-a3", "not-a-package"), undefined);
  assert.equal(normalizeSensorPackageVariant("tmag5170-a1", "lpg-to92"), undefined);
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

test("TMAG5170 applies independent X, Y, and Z full-scale ranges", () => {
  const result = calculateTmag5170([12.5, 25, 50], [25, 50, 100]);

  assert.deepEqual(result.rangesMt, [25, 50, 100]);
  assert.deepEqual(result.axes.map((axis) => axis.code12), [1024, 1024, 1024]);
  assert.deepEqual(result.axes.map((axis) => axis.lsbUt), [25_000 / 2048, 50_000 / 2048, 100_000 / 2048]);
  assert.deepEqual(normalizeTmag5170Ranges(undefined, 25), [25, 25, 25]);
  assert.deepEqual(normalizeTmag5170Ranges([25, 50, 100], 50), [25, 50, 100]);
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

test("DRV5055 scales its midpoint, sensitivity, and output at 3.3 V", () => {
  const result = calculateDrv5055([20, 20, 20], 85, 3.3);

  assert.equal(result.supplyV, 3.3);
  assert.equal(result.quiescentV, 1.65);
  assert.equal(result.sensitivityMvPerMt, 16.5);
  assert.ok(Math.abs(result.outputV - 1.98) < 1e-12);
  assert.ok(Math.abs(result.outputRatio - 0.6) < 1e-12);
  assert.ok(Math.abs(calculateDrv5055([0, 0, 1000], 85, 3.3).outputV - 3.1) < 1e-12);
  assert.equal(calculateDrv5055([0, 0, -1000], 85, 3.3).outputV, 0.2);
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

test("TMAG5133 and TMAG5134 use local Bx with independent polarity hysteresis", () => {
  const operated = calculateTmag5133([3.2, 100, 100]);
  const held = calculateTmag5133([2.5, 100, 100], {
    positive: operated.positive.active,
    negative: operated.negative.active,
  });
  const released = calculateTmag5133([2.1, 100, 100], {
    positive: held.positive.active,
    negative: held.negative.active,
  });

  assert.equal(operated.positive.active, true);
  assert.equal(operated.positive.logicLevel, "LOW");
  assert.equal(operated.negative.active, false);
  assert.equal(held.positive.active, true);
  assert.equal(released.positive.active, false);

  const highSensitivity = calculateTmag5134([-1.4, 500, 500]);
  assert.equal(highSensitivity.negative.active, true);
  assert.equal(highSensitivity.positive.active, false);
  assert.equal(highSensitivity.operateMt, 1.3);
  assert.equal(highSensitivity.releaseMt, 0.9);
});

test("Z-axis TMR bridges apply signed datasheet sensitivity and published boundaries", () => {
  const mdt = calculateTmr2584([500, -500, 10]);
  assert.equal(mdt.normalizedOutputMvPerV, -50);
  assert.equal(mdt.fieldState, "linear");
  assert.equal(calculateTmr2584([0, 0, 25]).fieldState, "outside-linear");

  const saturated = calculateTmr2584([0, 0, 31]);
  assert.equal(saturated.fieldState, "saturated");
  assert.equal(saturated.modeledFieldMt, 30);
  assert.equal(saturated.normalizedOutputMvPerV, -150);
  assert.equal(saturated.outputClipped, true);
  assert.equal(calculateTmr2584([0, 0, 401]).fieldState, "absolute-max");

  const allegro = calculateCt130([1000, -1000, 100]);
  assert.equal(allegro.normalizedOutputMvPerV, 80);
  assert.equal(allegro.fieldState, "linear");
  const beyondPublished = calculateCt130([0, 0, 151]);
  assert.equal(beyondPublished.fieldState, "outside-published");
  assert.equal(beyondPublished.modeledFieldMt, 150);
  assert.equal(beyondPublished.normalizedOutputMvPerV, 120);
});

test("new X-axis Hall and Z-axis TMR packages expose datasheet sensing locations", () => {
  assert.deepEqual(SENSOR_MODELS["tmag5133-d5d"].sensingOffsetMm, [-0.013, -0.025, -0.025]);
  assert.deepEqual(SENSOR_MODELS["tmag5134-b5d"].sensingOffsetMm, [-0.013, -0.025, -0.025]);
  assert.deepEqual(SENSOR_MODELS.ct130.sensingOffsetMm, [0, 0, -0.05]);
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
  assert.equal(normalizeSensorModel("tmag5133-d5d"), "tmag5133-d5d");
  assert.equal(normalizeSensorModel("tmag5134-b5d"), "tmag5134-b5d");
  assert.equal(normalizeSensorModel("tmr2584s"), "tmr2584s");
  assert.equal(normalizeSensorModel("ct130"), "ct130");
  assert.equal(normalizeHallRange("tmag5253", 40), 40);
  assert.equal(normalizeHallRange("tmag5253", 50), 80);
  assert.equal(normalizeHallRange("drv5055-a3", 50), 85);
  assert.equal(normalizeDrv5055Supply(3.3), 3.3);
  assert.equal(normalizeDrv5055Supply(5), 5);
  assert.equal(normalizeDrv5055Supply(undefined), 5);
});
