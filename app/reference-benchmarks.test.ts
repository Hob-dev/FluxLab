import assert from "node:assert/strict";
import test from "node:test";

import {
  getReferenceBenchmark,
  instantiateReferenceBenchmark,
  REFERENCE_BENCHMARKS,
} from "./reference-benchmarks.ts";

test("benchmark catalog keeps explicit source provenance", () => {
  assert.equal(REFERENCE_BENCHMARKS.length, 4);
  for (const benchmark of REFERENCE_BENCHMARKS) {
    assert.match(benchmark.source, /^https:\/\/(www\.)?ti\.com\//);
    assert.ok(benchmark.note.length > 80);
  }
});

test("TMAG5253 curve benchmarks retain their visually read targets and no-fit geometry", () => {
  const slide = getReferenceBenchmark("ti-tmag5253-slide-by");
  const headOn = getReferenceBenchmark("ti-tmag5253-head-on");

  assert.ok(slide);
  assert.ok(headOn);
  assert.equal(slide.badge, "Curve");
  assert.equal(slide.comparisonMode, "magnitude");
  assert.deepEqual(slide.samples.map((sample) => sample.targetFieldMt), [undefined, 72, undefined, 72, undefined]);
  assert.deepEqual(slide.magnets[0].dimensions, [5, 5, 5]);
  assert.equal(slide.magnets[0].position[2], 5.7);

  assert.equal(headOn.badge, "Curve");
  assert.deepEqual(headOn.samples.map((sample) => sample.targetFieldMt), [13, 24, 56]);
  assert.deepEqual(headOn.samples.map((sample) => sample.positionMm), [12.7, 10.2, 7.7]);
});

test("TMAG5170 quad benchmark preserves TI geometry and independent axis ranges", () => {
  const benchmark = getReferenceBenchmark("ti-tmag5170-quad-encoder");
  assert.ok(benchmark);

  const centers = benchmark.sensors.map((sensor) => sensor.position[0] - 0.27);
  assert.deepEqual(centers, [-37.5, -12.5, 12.5, 37.5]);
  assert.deepEqual(benchmark.sensors.map((sensor) => sensor.hallRanges), [
    [25, 50, 50],
    [25, 50, 50],
    [25, 50, 50],
    [25, 50, 50],
  ]);

  const instance = instantiateReferenceBenchmark(benchmark);
  instance.sensors[0].hallRanges![0] = 100;
  assert.deepEqual(benchmark.sensors[0].hallRanges, [25, 50, 50]);
});

test("DRV5055 reproduction remains labeled as fitted", () => {
  const benchmark = getReferenceBenchmark("ti-drv5055-slide-by");
  assert.ok(benchmark);
  assert.equal(benchmark.badge, "Fitted");
  assert.match(benchmark.note, /not an independent accuracy check/i);
});
