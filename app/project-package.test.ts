import assert from "node:assert/strict";
import test from "node:test";

import { decodeFluxLabProjectFile, encodeFluxLabProject, FLUXLAB_PROJECT_MIME } from "./project-package.ts";
import type { FluxLabProjectFile } from "./project-file.ts";

const fixture: FluxLabProjectFile = {
  version: 8,
  projectId: "package-fixture",
  name: "Compressed CAD fixture",
  magnets: [],
  softBodies: [],
  cadAssemblies: [],
  sensors: [],
  view: { plane: "xy", planeOffset: 0, translationSnapMm: 0.5, rotationSnapDeg: 5 },
  motion: { steps: 20, targets: {} },
};

test("portable FluxLab packages gzip and decode project version 8", async () => {
  const blob = await encodeFluxLabProject(fixture);
  assert.equal(blob.type, FLUXLAB_PROJECT_MIME);
  assert.deepEqual(JSON.parse(await decodeFluxLabProjectFile(blob)), fixture);
});

test("portable project decoder remains compatible with legacy JSON files", async () => {
  const blob = new Blob([JSON.stringify(fixture)], { type: "application/json" });
  assert.deepEqual(JSON.parse(await decodeFluxLabProjectFile(blob)), fixture);
});
