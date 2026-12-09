/** Exercise the real frontend codec with a generated CAD prototype. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createFluxLabProject, parseFluxLabProjectJson } from "../../app/project-file.ts";
import { decodeFluxLabProjectFile, encodeFluxLabProject } from "../../app/project-package.ts";

const bytes = await readFile(process.argv[2]);
const original = JSON.parse(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes).toString() : bytes.toString());
const state = parseFluxLabProjectJson(await decodeFluxLabProjectFile(new Blob([bytes])));
assert.deepEqual(state.cadAssemblies, original.cadAssemblies);
assert.deepEqual(state.motion, original.motion);
const exported = createFluxLabProject({
  projectId: state.projectId, projectName: state.name, savedAt: state.savedAt,
  magnets: state.magnets, softBodies: state.softBodies, cadAssemblies: state.cadAssemblies,
  sensors: state.sensors, ...state.view, motionSteps: state.motion.steps, motionTargets: state.motion.targets,
});
const reopened = parseFluxLabProjectJson(await decodeFluxLabProjectFile(await encodeFluxLabProject(exported)));
// JSON.stringify represents -0 as 0. Permit only that numerically identical
// sign-of-zero change; retain strict comparisons for all other data/fields.
const unsignedZeros = value => typeof value === "number" && Object.is(value, -0) ? 0
  : Array.isArray(value) ? value.map(unsignedZeros)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unsignedZeros(item)]))
  : value;
assert.deepEqual(unsignedZeros(reopened), unsignedZeros(state));
console.log(JSON.stringify({ status: "passed", project: state.name, bodies: state.cadAssemblies[0].bodies.length,
  frames: state.motion.steps, magnetAxes: state.cadAssemblies[0].bodies.filter(b => b.role === "permanent_magnet").map(b => ({ name: b.name, axis: b.magnet.magnetizationDirection })),
  nativeFrontendRoundTrip: true }, null, 2));
