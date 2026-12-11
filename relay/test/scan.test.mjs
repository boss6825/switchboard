// Outbound scanning: what counts as a secret, what counts as personal data,
// and the ordinary text that must pass.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scan } from "../src/scan.mjs";

// Assembled at run time so no literal in this file trips a secret scanner.
const k = (...parts) => parts.join("");
const kinds = (text) => scan(text).map((f) => f.kind).sort();

test("finds common credentials", () => {
  assert.deepEqual(kinds(k("key: AKIA", "ABCDEFGHIJKLMNOP")), ["aws_access_key"]);
  assert.deepEqual(kinds(k("ghp_", "a".repeat(36))), ["github_token"]);
  assert.deepEqual(kinds(k("sk-ant-", "api03-", "b".repeat(30))), ["anthropic_key"]);
  assert.deepEqual(kinds(k("sk-proj-", "c".repeat(40))), ["openai_key"]);
  assert.deepEqual(kinds(k("xoxb-", "1234567890-abcdefghij")), ["slack_token"]);
  assert.deepEqual(kinds(k("rzp_", "live_", "AbCdEfGhIjKlMn")), ["razorpay_key"]);
  assert.deepEqual(kinds(k("sk_", "live_", "d".repeat(24))), ["stripe_key"]);
  assert.deepEqual(kinds(k("-----BEGIN OPENSSH ", "PRIVATE KEY-----")), ["private_key"]);
  assert.deepEqual(kinds(k("eyJ", "hbGciOiJIUzI1NiJ9", ".eyJ", "zdWIiOiIxMjM0NTY3ODkwIn0", ".", "dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U")), ["jwt"]);
  assert.deepEqual(kinds(k("swp_", "e".repeat(32))), ["switchboard_token"]);
  assert.deepEqual(kinds(k("postgres://app:", "s3cretPassw0rd", "@db.internal:5432/shop")), ["url_password"]);
  assert.deepEqual(kinds(k("API_KEY=", "f9A8b7C6d5E4f3G2h1J0")), ["assigned_secret"]);
});

test("finds personal data", () => {
  assert.deepEqual(kinds("write to priya.k@gmail.com"), ["email"]);
  assert.deepEqual(kinds("call +91 98765 43210"), ["phone"]);
  assert.deepEqual(kinds("or 9876543210 after six"), ["phone"]);
  assert.deepEqual(kinds("card 4111 1111 1111 1111"), ["card_number"]);
  assert.deepEqual(kinds("PAN ABCPE1234F"), ["pan"]);
});

test("ordinary engineering text passes", () => {
  for (const text of [
    "Sessions now expire after 12h; see auth/session.ts and the commit a1b2c3d4e5f6.",
    "const token = getToken(); password = os.environ['DB_PASSWORD']",
    "postgres://user:password@localhost:5432/dev is the local default",
    "The job took 1764950400000 ms? No: started at 1764950400 (unix seconds).",
    "Order 4111111111111112 failed Luhn so it is not a card.",
    "Co-Authored-By: Claude <noreply@anthropic.com>, docs at team@example.com",
    "sk-short is not a key; skeleton-loader is a component",
    "Version 2026.10.22-27dcf5f shipped",
  ]) assert.deepEqual(scan(text), [], text);
});

test("findings never carry the whole secret", () => {
  const secret = k("ghp_", "Z".repeat(36));
  const [f] = scan(`token ${secret}`);
  assert.equal(f.type, "secret");
  assert.ok(!f.excerpt.includes("Z".repeat(10)), f.excerpt);
  assert.match(f.excerpt, /^ghp_…/);
});
