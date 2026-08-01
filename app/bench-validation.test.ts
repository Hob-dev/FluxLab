import assert from "node:assert/strict";
import test from "node:test";
import { BENCH_CSV_HEADER, compareBenchCase, groupBenchMeasurements, parseBenchCsv } from "./bench-validation.ts";

const row = (measured: number, replicate: number) => [
  "steel-gap-1", "cartech-430fr",
  12, 12, 1, 0, 0, 0, 0, 0, 0,
  4, 4, 2, 0, 0, 4, 0, 0, 0, 1200,
  0, 0, -2, 0, 0, 0,
  "z", 20, measured, 0.5, replicate,
].join(",");

test("bench CSV parser and grouping retain fixture geometry and replicate statistics", () => {
  const measurements = parseBenchCsv(`${BENCH_CSV_HEADER}\n${row(10, 1)}\n${row(12, 2)}`);
  const [benchCase] = groupBenchMeasurements(measurements);
  assert.equal(benchCase.caseId, "steel-gap-1");
  assert.equal(benchCase.measuredMeanMt, 11);
  assert.equal(benchCase.measuredStdDevMt, Math.SQRT2);
  assert.equal(benchCase.replicates, 2);
});

test("bench comparison uses the larger of ten percent and measurement uncertainty", () => {
  const [benchCase] = groupBenchMeasurements(parseBenchCsv(`${BENCH_CSV_HEADER}\n${row(10, 1)}`));
  assert.equal(compareBenchCase(benchCase, 10.8).passes, true);
  assert.equal(compareBenchCase(benchCase, 11.2).passes, false);
});

test("bench CSV parser reports a missing required column", () => {
  assert.throws(() => parseBenchCsv("case_id,material_id\na,b"), /Missing CSV columns/);
});

test("replicates reject inconsistent fixture geometry", () => {
  const inconsistent = row(12, 2).replace("12,12,1", "13,12,1");
  assert.throws(
    () => groupBenchMeasurements(parseBenchCsv(`${BENCH_CSV_HEADER}\n${row(10, 1)}\n${inconsistent}`)),
    /identical geometry/,
  );
});

test("comparison requires matching field direction", () => {
  const [benchCase] = groupBenchMeasurements(parseBenchCsv(`${BENCH_CSV_HEADER}\n${row(10, 1)}`));
  const comparison = compareBenchCase(benchCase, -10);
  assert.equal(comparison.directionMatches, false);
  assert.equal(comparison.passes, false);
});
