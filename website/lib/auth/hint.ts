// Dependency-free, so the landing page can check it without loading the API layer.
import { HINT_COOKIE, readCookie } from "@/lib/api/cookies";

/**
 * Whether it is worth asking the backend at all. The session cookie is httpOnly, so the page
 * cannot see it; the backend also sets a readable hint cookie. Without it, the static landing
 * page makes no request, so anonymous visits cost the backend nothing.
 */
export const maybeSignedIn = (cookies = typeof document === "undefined" ? "" : document.cookie): boolean =>
  readCookie(cookies, HINT_COOKIE) === "1";
