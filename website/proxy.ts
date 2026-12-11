import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/api/cookies";

/** Paths that need a session. The dashboard page also confirms the session with the backend. */
const PROTECTED = ["/dashboard"];

/** Lower-cased, dot segments resolved, repeated and trailing slashes removed. */
export function normalizePath(pathname: string): string {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // keep it as it is; a bad escape still can't match a protected path by accident
  }
  const parts: string[] = [];
  for (const part of decoded.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part.toLowerCase());
  }
  return `/${parts.join("/")}`;
}

export function isProtected(pathname: string): boolean {
  const path = normalizePath(pathname);
  return PROTECTED.some((root) => path === root || path.startsWith(`${root}/`));
}

export function proxy(request: NextRequest) {
  if (!isProtected(request.nextUrl.pathname)) return NextResponse.next();
  if (request.cookies.get(SESSION_COOKIE)?.value) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  const url = request.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = `?next=${encodeURIComponent(normalizePath(request.nextUrl.pathname))}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Only the protected area: the landing page stays a static file from the CDN, with no proxy run per visit.
  // Other spellings (/Dashboard, /dashboard/, /x/../dashboard) are 404s or are normalised to this path by
  // Next.js before routing, and the dashboard page checks the session itself as well.
  matcher: ["/dashboard", "/dashboard/:path*"],
};
