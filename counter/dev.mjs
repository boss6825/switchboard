// Local stand-in for Vercel: serves index.html and routes /api/<name> to
// api/<name>.js the way Vercel does. Without Redis env vars the counts live in
// memory and vanish when this process stops.
//   node dev.mjs            -> http://localhost:3787

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3787;

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    try {
      // vercel.json's rewrite: /go/<src> -> /api/go?src=<src>
      const go = url.pathname.match(/^\/go\/([^/]+)$/);
      if (go) {
        url.pathname = "/api/go";
        url.searchParams.set("src", decodeURIComponent(go[1]));
      }
      const api = url.pathname.match(/^\/api\/([a-z-]+)$/);
      if (api) {
        const file = path.join(root, "api", `${api[1]}.js`);
        if (!fs.existsSync(file)) return send(res, 404, "not found");
        const mod = await import(file);
        const body = ["GET", "HEAD"].includes(req.method) ? undefined : await readBody(req);
        const headers = { ...req.headers, "x-forwarded-for": req.socket.remoteAddress || "local" };
        const out = await mod.default.fetch(new Request(url, { method: req.method, headers, body }));
        res.writeHead(out.status, Object.fromEntries(out.headers));
        return res.end(Buffer.from(await out.arrayBuffer()));
      }
      if (url.pathname === "/" || url.pathname === "/index.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(fs.readFileSync(path.join(root, "index.html")));
      }
      send(res, 404, "not found");
    } catch (e) {
      console.error(e);
      send(res, 500, String(e.message || e));
    }
  })
  .listen(port, () => console.log(`counter on http://localhost:${port}`));

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function send(res, status, text) {
  res.writeHead(status, { "content-type": "text/plain" });
  res.end(text);
}
