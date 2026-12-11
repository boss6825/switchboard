#!/usr/bin/env node
// Checks the static site before it deploys: every internal link and asset points at a file,
// no page runs inline script (the CSP forbids it), vercel.json parses, and app.js compiles.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";

const root = process.argv[2] || "site";
const problems = [];
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
})(root);

const exists = (urlPath) => {
  const clean = urlPath.split(/[?#]/)[0].replace(/\/$/, "") || "/";
  if (clean === "/") return existsSync(join(root, "index.html"));
  const p = join(root, clean);
  return existsSync(p) || existsSync(`${p}.html`) || existsSync(join(p, "index.html"));
};

for (const f of files.filter((f) => f.endsWith(".html"))) {
  const html = readFileSync(f, "utf8");
  const name = relative(root, f);
  for (const m of html.matchAll(/\s(?:href|src)="(\/[^"]*)"/g)) if (!exists(m[1])) problems.push(`${name}: ${m[1]} does not exist`);
  for (const m of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>/g)) problems.push(`${name}: inline <script> is blocked by the CSP: ${m[0]}`);
  if (/\son[a-z]+="/i.test(html)) problems.push(`${name}: inline event handler is blocked by the CSP`);
  if (!/<title>[^<]+<\/title>/.test(html)) problems.push(`${name}: no <title>`);
  if (!/<html lang="/.test(html)) problems.push(`${name}: no lang on <html>`);
}

try {
  JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
} catch (e) {
  problems.push(`vercel.json: ${e.message}`);
}
for (const f of files.filter((f) => f.endsWith(".js"))) {
  try {
    execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
  } catch (e) {
    problems.push(`${relative(root, f)}: ${String(e.stderr).trim()}`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`site ok: ${files.length} files checked`);
