// Cookie names and a reader, with no dependencies: the landing page uses these, so they must not
// pull in the schemas (zod) or the API client.

/** The session cookie is httpOnly; the hint is readable by the page. Both are set by the backend. */
export const SESSION_COOKIE = "sb_session";
export const HINT_COOKIE = "sb_signed_in";

export function readCookie(cookies: string, name: string): string | undefined {
  for (const part of cookies.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}
