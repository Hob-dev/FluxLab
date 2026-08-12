import assert from "node:assert/strict";
import test from "node:test";

import { fieldArrowTransform } from "./field-arrows.ts";

test("batched arrows preserve ArrowHelper origin, direction, and sizing formulas", () => {
  const arrow = fieldArrowTransform([10, -4, 2], [3, 4, 0], 10);
  assert.deepEqual(arrow.origin, [0.01, -0.004, 0.002]);
  assert.deepEqual(arrow.direction, [0.6, 0.8, 0]);
  assert.equal(arrow.length, 0.00035 + 0.00135 * 0.5);
  assert.equal(arrow.headLength, arrow.length * 0.28);
  assert.equal(arrow.shaftLength, arrow.length - arrow.headLength);
  assert.equal(arrow.headWidth, arrow.length * 0.16);
});

test("zero arrows retain the existing upward fallback", () => {
  assert.deepEqual(fieldArrowTransform([0, 0, 0], [0, 0, 0], 0).direction, [0, 1, 0]);
});
