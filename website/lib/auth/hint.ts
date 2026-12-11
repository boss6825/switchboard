// Dependency-free, so the landing page can check it without loading the API layer.
import { HINT_COOKIE, readCookie } from "@/lib/api/cookies";

const MONTH = 60 * 60 * 24 * 30; // the relay's sessions last 30 days from last use

/**
 * Whether it is worth asking the relay at all. The session cookie is httpOnly and lives on the
 * relay's host, so the page cannot see it. Instead the site keeps its own readable hint, set after
 * the relay confirms a session and cleared on sign-out or a 401. Without it, static pages make no
 * request, so anonymous visits cost the relay nothing.
 */
export const maybeSignedIn = (cookies = typeof document === "undefined" ? "" : document.cookie): boolean =>
  readCookie(cookies, HINT_COOKIE) === "1";

/** Sets or clears the hint. It grants nothing: every real check asks the relay. */
export function setSignedInHint(on: boolean) {
  if (typeof document === "undefined") return;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${HINT_COOKIE}=${on ? "1" : ""}; Path=/; Max-Age=${on ? MONTH : 0}; SameSite=Lax${secure}`;
}

/** Fired on window whenever the session is known to have changed; detail is the account or null. */
export const SESSION_EVENT = "sb:session";

/** Updates the hint and tells every mounted component (the nav, the hero) who is signed in now. */
export function announceSession<T>(account: T | null) {
  setSignedInHint(account !== null);
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(SESSION_EVENT, { detail: account }));
}
