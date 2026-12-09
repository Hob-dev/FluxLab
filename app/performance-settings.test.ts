import assert from "node:assert/strict";
import test from "node:test";

import {
  createSimulationClientId,
  DEFAULT_PERFORMANCE_SETTINGS,
  normalizePerformanceSettings,
  readPerformanceSettings,
  writePerformanceSettings,
} from "./performance-settings.ts";

test("live request client IDs are unique to a page session", () => {
  let sequence = 0;
  const randomUuid = () => `session-${++sequence}`;
  assert.equal(createSimulationClientId(randomUuid), "fluxlab-session-1");
  assert.equal(createSimulationClientId(randomUuid), "fluxlab-session-2");
});

test("live field lines default off and older or malformed storage migrates safely", () => {
  assert.deepEqual(normalizePerformanceSettings(null), DEFAULT_PERFORMANCE_SETTINGS);
  assert.deepEqual(normalizePerformanceSettings({ version: 0 }), DEFAULT_PERFORMANCE_SETTINGS);
  assert.equal(normalizePerformanceSettings({ liveFieldLinesWhileDragging: true }).liveFieldLinesWhileDragging, true);
  assert.deepEqual(readPerformanceSettings({ getItem: () => "not-json" }), DEFAULT_PERFORMANCE_SETTINGS);
});

test("performance preference round trips independently of project state", () => {
  let stored = "";
  const storage = {
    getItem: () => stored,
    setItem: (_key: string, value: string) => { stored = value; },
  };
  writePerformanceSettings(storage, { version: 1, liveFieldLinesWhileDragging: true });
  assert.equal(readPerformanceSettings(storage).liveFieldLinesWhileDragging, true);
});
