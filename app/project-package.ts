import type { FluxLabProjectFile } from "./project-file.ts";

export const FLUXLAB_PROJECT_MIME = "application/vnd.fluxlab.project+gzip";

const gzipHeader = (bytes: Uint8Array) => bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

export const encodeFluxLabProject = async (project: FluxLabProjectFile): Promise<Blob> => {
  const json = JSON.stringify(project);
  const source = new Blob([json], { type: "application/json" });
  if (typeof CompressionStream !== "function") return new Blob([json], { type: FLUXLAB_PROJECT_MIME });
  const compressed = source.stream().pipeThrough(new CompressionStream("gzip"));
  return new Blob([await new Response(compressed).arrayBuffer()], { type: FLUXLAB_PROJECT_MIME });
};

export const decodeFluxLabProjectFile = async (file: Blob): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!gzipHeader(bytes)) return new TextDecoder().decode(bytes);
  if (typeof DecompressionStream !== "function") {
    throw new Error("This browser cannot open compressed FluxLab project packages.");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
};

