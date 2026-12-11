/** Where to go after signing in when no (valid) ?next= is given. */
export const DEFAULT_AFTER_SIGN_IN = "/dashboard";

/**
 * Only same-origin relative paths are allowed as a redirect target, so ?next= can never send a
 * visitor to another site. Anything else (https://evil.com, //evil.com, /\evil.com,
 * javascript:..., encoded tricks) falls back to the default.
 */
export function safeNext(value: string | null | undefined, fallback = DEFAULT_AFTER_SIGN_IN): string {
  if (!value || typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(value)) return fallback;
  // encoded control characters and backslashes too (%0d%0a, %5c ...)
  if (/%(?:[01][0-9a-f]|7f|5c)/i.test(value)) return fallback;
  try {
    const base = "https://same-origin.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

// Google sign-in leaves the site (Google posts to the relay, the relay sends the browser to "/"),
// and the emailed link opens in a new tab, so ?next= can't ride along. It waits in localStorage
// instead, for at most 20 minutes, and is checked again with safeNext when it is used.
const PENDING_KEY = "sb_after_sign_in";
const PENDING_MS = 20 * 60 * 1000;

type Pending = { next: string; at: number };

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // storage blocked (some private modes)
  }
}

/** Remembers where to go once the sign-in that is starting now finishes. */
export function rememberNext(next: string, now = Date.now()) {
  storage()?.setItem(PENDING_KEY, JSON.stringify({ next: safeNext(next), at: now } satisfies Pending));
}

/** True while a sign-in started from this browser in the last 20 minutes. */
export function signInPending(now = Date.now()): boolean {
  return readPending(now) !== null;
}

/** Where to go after a finished sign-in, once: the remembered path, or the fallback. */
export function takeNext(fallback = DEFAULT_AFTER_SIGN_IN, now = Date.now()): string {
  const pending = readPending(now);
  storage()?.removeItem(PENDING_KEY);
  return pending ? safeNext(pending.next, fallback) : fallback;
}

function readPending(now: number): Pending | null {
  try {
    const value = JSON.parse(storage()?.getItem(PENDING_KEY) ?? "null") as Partial<Pending> | null;
    if (!value || typeof value.next !== "string" || typeof value.at !== "number") return null;
    if (now - value.at > PENDING_MS || value.at > now + 60_000) return null;
    return { next: value.next, at: value.at };
  } catch {
    return null;
  }
}
