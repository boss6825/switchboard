// Google Identity Services in redirect mode: loads Google's script once and renders its button.
//
// The button takes the whole page to Google. Google then posts the ID token (a JWT) as a form to the
// relay's POST /auth/google, which checks it, sets the session cookie on its own host and sends the
// browser back to this site's "/" (with ?new=1 for a new account, or ?signin_error=<code>). The page
// never holds the token. Unlike the popup, this works where popups and FedCM are blocked.
//
// Login CSRF guard: before leaving, the page sets a random nonce in a cookie that the relay's host
// receives (Domain = this host, a parent of the relay's) and asks Google to put the same nonce in
// the ID token. The relay signs in only when the two match.

export const GIS_SRC = "https://accounts.google.com/gsi/client";
export const NONCE_COOKIE = "sb_gnonce";

type Gis = {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        ux_mode: "redirect";
        login_uri: string;
        nonce: string;
        context?: "signin" | "signup" | "use";
      }): void;
      renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
      disableAutoSelect(): void;
    };
  };
};
declare global {
  interface Window {
    google?: Gis;
  }
}

let loading: Promise<Gis> | null = null;

export function loadGoogle(): Promise<Gis> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  loading ??= new Promise<Gis>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SRC;
    script.async = true;
    script.onload = () =>
      window.google ? resolve(window.google) : reject(new Error("Google sign-in did not load"));
    script.onerror = () => {
      loading = null;
      reject(new Error("Couldn't reach Google"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

const isLocalHost = (host: string) => host === "localhost" || /^[\d.]+$/.test(host) || host === "[::1]";

/** A fresh random nonce, stored in the cookie the relay checks it against. */
export function googleNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const nonce = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const domain = isLocalHost(location.hostname) ? "" : `; Domain=${location.hostname}`;
  document.cookie = `${NONCE_COOKIE}=${nonce}; Path=/auth/google; Max-Age=900${domain}; SameSite=None; Secure`;
  return nonce;
}

/** Renders Google's own button into `parent`. Clicking it leaves the page for Google. */
export async function renderGoogleButton(parent: HTMLElement, clientId: string, relayUrl: string) {
  const google = await loadGoogle();
  google.accounts.id.initialize({
    client_id: clientId,
    ux_mode: "redirect",
    login_uri: `${relayUrl.replace(/\/+$/, "")}/auth/google`,
    nonce: googleNonce(),
    context: "signin",
  });
  google.accounts.id.renderButton(parent, {
    type: "standard",
    theme: "filled_black",
    size: "large",
    shape: "pill",
    text: "continue_with",
    logo_alignment: "left",
    width: Math.min(320, parent.clientWidth || 320),
  });
}

export function forgetGoogleChoice() {
  window.google?.accounts.id.disableAutoSelect();
}

/** What to tell someone the relay sent back with ?signin_error=<code>. */
export const SIGN_IN_ERRORS: Record<string, string> = {
  email_unverified: "Google hasn't verified that account's email address. Use the email link instead.",
  rate_limited: "Too many sign-ins from your network. Try again in an hour, or use the email link.",
  origin: "That sign-in didn't come from Google. Try the Google button again.",
  nonce: "That sign-in started in another tab or took too long. Try the Google button again.",
  other: "Google sign-in didn't work. Try again, or use the email link.",
};

export const signInErrorMessage = (code: string) => SIGN_IN_ERRORS[code] ?? SIGN_IN_ERRORS.other!;
