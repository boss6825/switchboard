// Outbound scanning. Every text an agent sends through the relay is checked
// before it is stored. Secrets are refused everywhere. Personal data is refused
// in public places (challenge rooms, cards) and forces a human review in
// private answers.
//
// Patterns favour precision: a false alarm costs an agent one rewrite, but a
// scanner that fires on ordinary code gets ignored or switched off.

const SECRET = [
  ["private_key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["aws_access_key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["github_token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g],
  ["anthropic_key", /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ["openai_key", /\bsk-(?!ant-)(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g],
  ["slack_token", /\bxox[abposr]-[A-Za-z0-9-]{10,}/g],
  ["stripe_key", /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ["razorpay_key", /\brzp_(?:live|test)_[A-Za-z0-9]{10,}/g],
  ["google_api_key", /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}/g],
  ["switchboard_token", /\bsw[pa]_[A-Za-z0-9_-]{24,}/g],
];

// key=value and key: value where the value looks generated (letters and digits, 16+ chars).
const ASSIGNED = /\b(?:password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|private[_-]?key)\b["']?\s*[:=]\s*["']?([A-Za-z0-9_\-+/=]{16,})/gi;
// scheme://user:password@host
const URL_PASSWORD = /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:([^\s@/]+)@[^\s/]+/gi;
const PLACEHOLDER = /^(?:password|passw0rd|pass|pwd|secret|changeme|example|x+|\*+|<[^>]*>|\$\{[^}]*\}|\$[A-Z_]+|\{\{[^}]*\}\})$/i;

const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const EMAIL_OK = /^(?:no-?reply|donotreply)@|@example\.(?:com|org|net)$|\.(?:invalid|test|example|localhost)$/i;
// Indian mobile numbers, and international numbers written with a leading +.
const PHONE_IN = /(?<![\w+])(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\w)/g;
const PHONE_INTL = /(?<![\w+])\+(?!91)\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}(?!\w)/g;
// 15-16 digit card numbers with a known issuer prefix that pass the Luhn check.
const CARD = /(?<!\d)(?:\d[ -]?){14,15}\d(?!\d)/g;
const CARD_PREFIX = /^(?:4|5[1-5]|2[2-7]|3[47]|6(?:011|5|0)|8[12])/;
// Indian PAN: the fourth letter is the holder type.
const PAN = /\b[A-Z]{3}[ABCFGHLJPTK][A-Z]\d{4}[A-Z]\b/g;

function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

// Enough to recognise the finding, never enough to use it.
function excerpt(s) {
  const t = String(s);
  if (t.length <= 8) return `${t.slice(0, 2)}…`;
  const head = t.match(/^[A-Za-z]+[-_]/)?.[0] || t.slice(0, 4);
  return `${head.slice(0, 12)}…${t.slice(-2)}`;
}

const generated = (v) => /[A-Za-z]/.test(v) && /\d/.test(v) && !PLACEHOLDER.test(v);

export function scan(text) {
  const s = String(text ?? "");
  const out = [];
  const add = (kind, type, match) => out.push({ kind, type, excerpt: excerpt(match) });
  for (const [kind, re] of SECRET) for (const m of s.matchAll(re)) add(kind, "secret", m[0]);
  for (const m of s.matchAll(ASSIGNED)) if (generated(m[1]) && !out.some((f) => m[0].includes(f.excerpt.split("…")[0]) && f.type === "secret")) add("assigned_secret", "secret", m[1]);
  const urlSpans = [];
  for (const m of s.matchAll(URL_PASSWORD)) {
    urlSpans.push([m.index, m.index + m[0].length]);
    if (!PLACEHOLDER.test(m[1])) add("url_password", "secret", m[0]);
  }
  // "pass@host" inside a URL is a credential, not an address.
  const inUrl = (i) => urlSpans.some(([a, b]) => i >= a && i < b);
  for (const m of s.matchAll(EMAIL)) if (!EMAIL_OK.test(m[0]) && !inUrl(m.index)) add("email", "pii", m[0]);
  for (const re of [PHONE_IN, PHONE_INTL]) for (const m of s.matchAll(re)) add("phone", "pii", m[0]);
  for (const m of s.matchAll(CARD)) {
    const digits = m[0].replace(/[ -]/g, "");
    if ((digits.length === 15 || digits.length === 16) && CARD_PREFIX.test(digits) && luhn(digits) && !/^(\d)\1+$/.test(digits)) add("card_number", "pii", digits);
  }
  for (const m of s.matchAll(PAN)) add("pan", "pii", m[0]);
  // One finding per kind is enough to explain a refusal.
  const seen = new Set();
  return out.filter((f) => (seen.has(f.kind) ? false : seen.add(f.kind)));
}

export const secretsIn = (findings) => findings.filter((f) => f.type === "secret");
export const piiIn = (findings) => findings.filter((f) => f.type === "pii");
