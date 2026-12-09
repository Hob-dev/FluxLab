import type { MagnetTransform } from "./motion-simulation";
import type { Magnet, Sensor, Vec3 } from "./reference-benchmarks";
import type { SoftMagneticBody } from "./soft-magnetic-materials";
import type { CadBody } from "./cad-assembly";

export type SceneClipboard =
  | { kind: "magnet"; object: Magnet; target: MagnetTransform }
  | { kind: "soft-body"; object: SoftMagneticBody; target: MagnetTransform }
  | { kind: "cad-body"; object: CadBody; target: MagnetTransform }
  | { kind: "sensor"; object: Sensor; target: MagnetTransform };

export type PastedSceneObject = SceneClipboard;

const offsetX = (vector: Vec3, distanceMm: number): Vec3 => [
  vector[0] + distanceMm,
  vector[1],
  vector[2],
];

export const cloneSceneClipboard = (clipboard: SceneClipboard): SceneClipboard => structuredClone(clipboard);

export const nextSceneCopyName = (sourceName: string, existingNames: Iterable<string>) => {
  const names = new Set(existingNames);
  const base = `${sourceName} copy`;
  if (!names.has(base)) return base;
  let suffix = 2;
  while (names.has(`${base} ${suffix}`)) suffix += 1;
  return `${base} ${suffix}`;
};

export const pasteSceneClipboard = (
  clipboard: SceneClipboard,
  id: string,
  existingNames: Iterable<string>,
  offsetMm = 2,
): PastedSceneObject => {
  const copy = cloneSceneClipboard(clipboard);
  copy.object.id = id;
  copy.object.name = nextSceneCopyName(copy.object.name, existingNames);
  copy.object.position = offsetX(copy.object.position, offsetMm);
  copy.target.position = offsetX(copy.target.position, offsetMm);
  if (copy.target.hinge) copy.target.hinge.pivot = offsetX(copy.target.hinge.pivot, offsetMm);
  return copy;
};
