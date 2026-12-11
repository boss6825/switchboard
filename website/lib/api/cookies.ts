// Cookie names and a reader, with no dependencies: the landing page uses these, so they must not
// pull in the schemas (zod) or the API client.

/** The relay's session cookie: httpOnly, on the relay's own host. This site never sees it. */
export const SESSION_COOKIE = "sb_session";
/**
 * A readable "1" this site sets on its own host after a successful sign-in check, and clears on
 * sign-out or a 401. It grants nothing; it only tells the static pages whether asking the relay
 * "who am I?" is worth a request, so anonymous visits cost the relay nothing.
 */
export const HINT_COOKIE = "sb_signed_in";

export function readCookie(cookies: string, name: string): string | undefined {
  for (const part of cookies.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return rest.join("=");
      }
    }
  }
  return undefined;
}
