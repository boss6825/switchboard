// HTTP security headers for every response. next.config.ts applies them; tests check them.
import type { Env } from "./config";

export const GOOGLE_ACCOUNTS = "https://accounts.google.com";
export const GOOGLE_AVATARS = "https://lh3.googleusercontent.com";

/**
 * The Content-Security-Policy.
 *
 * script-src keeps 'unsafe-inline' because the landing and sign-in pages are static files on the
 * CDN: Next.js writes small inline scripts into them at build time (the page's data for React), and
 * a static file can't carry a per-request nonce. External scripts are limited to our own origin and
 * Google Identity Services. 'unsafe-eval' is only allowed by the dev server, never in production.
 */
export function contentSecurityPolicy(
  env: Partial<Pick<Env, "NEXT_PUBLIC_API_BASE_URL" | "NEXT_PUBLIC_SITE_URL">>,
  dev = false,
): string {
  const api = env.NEXT_PUBLIC_API_BASE_URL ? ` ${env.NEXT_PUBLIC_API_BASE_URL}` : "";
  const directives: Record<string, string> = {
    "default-src": "'self'",
    "script-src": `'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} ${GOOGLE_ACCOUNTS}/gsi/client`,
    "style-src": `'self' 'unsafe-inline' ${GOOGLE_ACCOUNTS}/gsi/style`,
    "img-src": `'self' data: blob: ${GOOGLE_AVATARS}`,
    "font-src": "'self'",
    "connect-src": `'self'${api} ${GOOGLE_ACCOUNTS}/gsi/${dev ? " ws:" : ""}`,
    "frame-src": `${GOOGLE_ACCOUNTS}/gsi/`,
    "object-src": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
    "frame-ancestors": "'none'",
    "manifest-src": "'self'",
    "worker-src": "'self' blob:",
  };
  const policy = Object.entries(directives).map(([name, value]) => `${name} ${value}`);
  // Only for a site served over https. Safari applies it to http://localhost as well (Chrome doesn't),
  // which would send every script and stylesheet to an https://localhost that isn't there.
  if (!dev && env.NEXT_PUBLIC_SITE_URL?.startsWith("https://")) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

export function securityHeaders(
  env: Partial<Pick<Env, "NEXT_PUBLIC_API_BASE_URL" | "NEXT_PUBLIC_SITE_URL">>,
  dev = false,
) {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(env, dev) },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // the Google sign-in popup needs to talk back to this window
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    {
      key: "Permissions-Policy",
      value: [
        "accelerometer=()",
        "camera=()",
        "geolocation=()",
        "gyroscope=()",
        "magnetometer=()",
        "microphone=()",
        "payment=()",
        "usb=()",
        "browsing-topics=()",
        // FedCM, which Google sign-in uses where the browser supports it
        `identity-credentials-get=(self "${GOOGLE_ACCOUNTS}")`,
      ].join(", "),
    },
  ];
}
