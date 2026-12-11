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
