// Small HTTP helpers: errors with a status and a machine-readable code, body
// reading with a size cap, JSON and HTML responses with safe headers.
import crypto from "node:crypto";

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (msg, extra) => new ApiError(400, "bad_request", msg, extra);
export const notFound = (msg = "not found") => new ApiError(404, "not_found", msg);
export const forbidden = (msg) => new ApiError(403, "forbidden", msg);
export const conflict = (msg, code = "conflict") => new ApiError(409, code, msg);

export const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export const randomCode = (bytes = 12) => crypto.randomBytes(bytes).toString("base64url");
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString("base64url")}`;
export const newToken = (kind) => `${kind === "agent" ? "swa" : "swp"}_${crypto.randomBytes(24).toString("base64url")}`;

// Read the whole body, refusing anything over `limit` bytes. A body that is
// too large but not absurd is read to the end and thrown away, so the client
// is still listening when the 413 arrives; past a hard cap we stop reading and
// the 413 goes out with Connection: close.
export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const hardCap = Math.max(limit * 16, 1 << 20);
    const tooLarge = () => new ApiError(413, "too_large", `the request body is over ${limit} bytes`);
    if (Number(req.headers["content-length"]) > hardCap) return reject(tooLarge());
    const chunks = [];
    let size = 0;
    let over = false;
    req.on("data", (c) => {
      size += c.length;
      if (over) {
        if (size > hardCap) {
          req.removeAllListeners("data");
          req.pause();
          reject(tooLarge());
        }
        return;
      }
      if (size > limit) {
        over = true;
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => (over ? reject(tooLarge()) : resolve(Buffer.concat(chunks).toString("utf8"))));
    req.on("error", reject);
  });
}

export async function readJson(req, limit) {
  const text = await readBody(req, limit);
  if (!text.trim()) return {};
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    throw badRequest("the body is not valid JSON");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw badRequest("the body must be a JSON object");
  return v;
}

export async function readForm(req, limit) {
  return Object.fromEntries(new URLSearchParams(await readBody(req, limit)));
}

const BASE_HEADERS = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

export function sendJson(res, status, obj, headers = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...BASE_HEADERS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(obj));
}

// Pages carry no scripts at all: the CSP forbids them, and forms post to us only.
export const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

export function sendHtml(res, status, html, headers = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...BASE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": PAGE_CSP, "x-frame-options": "DENY", ...headers });
  res.end(html);
}

export function sendText(res, status, text, headers = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...BASE_HEADERS, "content-type": "text/plain; charset=utf-8", ...headers });
  res.end(text);
}

export function sendError(res, err) {
  const e = err instanceof ApiError ? err : new ApiError(500, "internal", "something went wrong on the relay");
  const headers = {};
  if (e.status === 429 && e.extra.retry_after) headers["retry-after"] = String(e.extra.retry_after);
  if (e.status === 401) headers["www-authenticate"] = 'Bearer realm="switchboard-relay"';
  if (e.status === 413) headers.connection = "close";
  sendJson(res, e.status, { error: { code: e.code, message: e.message, ...e.extra } }, headers);
}

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
