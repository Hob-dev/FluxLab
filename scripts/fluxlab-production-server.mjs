import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, request as proxyRequest } from "node:http";
import { spawn } from "node:child_process";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const clientRoot = resolve(root, "dist", "client");
const vinextCli = resolve(root, "node_modules", "vinext", "dist", "cli.js");
const host = "127.0.0.1";
const publicPort = Number(process.env.PORT ?? 3000);
const internalPort = Number(process.env.FLUXLAB_VINEXT_PORT ?? 3001);
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

// vinext 0.0.50 builds correct client assets but its Windows production
// StaticFileCache indexes nested paths with backslashes. Keep its SSR server
// private and serve the immutable client directory through this narrow proxy.
const vinext = spawn(process.execPath, [vinextCli, "start", "--host", host, "--port", String(internalPort)], {
  cwd: root,
  stdio: "inherit",
  windowsHide: true,
});

const server = createServer(async (incoming, outgoing) => {
  const pathname = new URL(incoming.url ?? "/", `http://${host}`).pathname;
  if (pathname.startsWith("/assets/")) {
    const relative = decodeURIComponent(pathname).replace(/^\/+/, "");
    const filePath = resolve(clientRoot, relative);
    if (!filePath.startsWith(clientRoot + sep)) {
      outgoing.writeHead(400).end("Bad Request");
      return;
    }
    try {
      const details = await stat(filePath);
      if (!details.isFile()) throw new Error("not a file");
      outgoing.writeHead(200, {
        "Content-Type": contentTypes[extname(filePath)] ?? "application/octet-stream",
        "Content-Length": details.size,
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      createReadStream(filePath).pipe(outgoing);
    } catch {
      outgoing.writeHead(404).end("Not Found");
    }
    return;
  }

  const proxied = proxyRequest({
    hostname: host,
    port: internalPort,
    path: incoming.url,
    method: incoming.method,
    headers: incoming.headers,
  }, (response) => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(outgoing);
  });
  proxied.on("error", () => outgoing.writeHead(503).end("FluxLab is starting"));
  incoming.pipe(proxied);
});

const shutdown = () => {
  server.close();
  if (!vinext.killed) vinext.kill();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
vinext.on("exit", (code) => {
  if (code && code !== 0) process.exitCode = code;
  server.close();
});
server.listen(publicPort, host);
