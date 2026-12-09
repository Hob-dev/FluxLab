/** Export the real frontend interpolation, without solving or changing a project. */
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { parseFluxLabProjectJson } from "../../app/project-file.ts";
import { captureSceneTransforms, objectsAtMotionFrame } from "../../app/motion-simulation.ts";

const [projectPath, output] = process.argv.slice(2);
if (!projectPath || !output) throw new Error("Provide project and new output filename");
const bytes = await readFile(projectPath);
const text = (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString();
const project = parseFluxLabProjectJson(text);
const objects = [...project.magnets, ...project.softBodies,
  ...project.cadAssemblies.flatMap(a => a.bodies), ...project.sensors];
const starts = captureSceneTransforms(objects);
const frames = Array.from({length:project.motion.steps},(_,index) => ({
  frame:index+1,
  transforms:objectsAtMotionFrame(objects,starts,project.motion.targets,index+1,project.motion.steps)
    .map(body => ({id:body.id,position:body.position,rotation:body.rotation})),
}));
await writeFile(output,JSON.stringify({projectSha256:createHash("sha256").update(bytes).digest("hex"),
  interpolation:"actual frontend objectsAtMotionFrame",frames}),{flag:"wx"});
console.log(JSON.stringify({output,frames:frames.length,objects:objects.length,projectUnchanged:true}));
