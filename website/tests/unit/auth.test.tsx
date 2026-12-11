import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HINT_COOKIE, SESSION_COOKIE } from "@/lib/api/contract";
import { MOCK_SCENARIO_COOKIE, createMockApi, mockUser, readCookie } from "@/lib/api/mock";
import { auth } from "@/lib/auth";
import { DEFAULT_AFTER_SIGN_IN, safeNext } from "@/lib/auth/redirect";
import { useSession } from "@/lib/auth/useSession";
import { inAppBrowser } from "@/lib/auth/webview";
import { isProtected, normalizePath } from "@/proxy";

const quick = () => createMockApi({ delayMs: 0 });

describe("mock auth", () => {
  it("signs in: sets the session and hint cookies, and /me returns the user", async () => {
    const api = quick();
    await expect(api.me()).resolves.toBeNull();
    await expect(api.signInWithGoogle("credential")).resolves.toEqual(mockUser);
    expect(readCookie(document.cookie, SESSION_COOKIE)).toBe("mock-session");
    expect(readCookie(document.cookie, HINT_COOKIE)).toBe("1");
    await expect(api.me()).resolves.toEqual(mockUser);
  });

  it("signs out: clears both cookies, and /me is signed out again", async () => {
    const api = quick();
    await api.signInWithGoogle("credential");
    await api.signOut();
    expect(readCookie(document.cookie, SESSION_COOKIE)).toBeUndefined();
    await expect(api.me()).resolves.toBeNull();
  });

  it("refuses an empty credential", async () => {
    await expect(quick().signInWithGoogle("")).rejects.toMatchObject({ status: 400 });
  });

  it("answers 401 for data when signed out, and follows the scenario cookie", async () => {
    const api = quick();
    await expect(api.agents()).rejects.toMatchObject({ status: 401 });
    await api.signInWithGoogle("credential");
    expect((await api.agents()).length).toBe(6);
    document.cookie = `${MOCK_SCENARIO_COOKIE}=empty; Path=/`;
    await expect(api.usage()).resolves.toEqual([]);
    document.cookie = `${MOCK_SCENARIO_COOKIE}=error; Path=/`;
    await expect(api.agents()).rejects.toMatchObject({ status: 503 });
  });

  it("reads the session from a forwarded Cookie header on the server", async () => {
    await expect(quick().me({ cookie: `${SESSION_COOKIE}=mock-session` })).resolves.toEqual(mockUser);
  });
});

describe("auth adapter", () => {
  it("only asks the backend when the hint cookie is set", () => {
    expect(auth.maybeSignedIn("")).toBe(false);
    expect(auth.maybeSignedIn(`a=b; ${HINT_COOKIE}=1`)).toBe(true);
  });

  it("useSession: signed out without asking, when there is no hint", async () => {
    const me = vi.spyOn(auth, "currentUser");
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.status).toBe("signed-out"));
    expect(me).not.toHaveBeenCalled();
  });

  it("useSession: a 401 from /me (null) means signed out", async () => {
    document.cookie = `${HINT_COOKIE}=1; Path=/`;
    vi.spyOn(auth, "currentUser").mockResolvedValue(null);
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.status).toBe("signed-out"));
  });

  it("useSession: signed in when /me returns the user, signed out if it fails", async () => {
    document.cookie = `${HINT_COOKIE}=1; Path=/`;
    vi.spyOn(auth, "currentUser").mockResolvedValueOnce(mockUser).mockRejectedValueOnce(new Error("down"));
    const first = renderHook(() => useSession());
    await waitFor(() => expect(first.result.current).toEqual({ status: "signed-in", user: mockUser }));
    const second = renderHook(() => useSession());
    await waitFor(() => expect(second.result.current.status).toBe("signed-out"));
  });
});

describe("safe redirects after sign-in", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["/#start", "/#start"],
    ["/dashboard?tab=usage", "/dashboard?tab=usage"],
    ["/a/../dashboard", "/dashboard"],
  ])("keeps the same-site path %s", (input, expected) => expect(safeNext(input)).toBe(expected));

  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "javascript:alert(1)",
    "http:/evil.com",
    "/%0d%0aSet-Cookie:x",
    "evil.com",
    "",
    null,
    undefined,
  ])("refuses %s", (input) => expect(safeNext(input as string)).toBe(DEFAULT_AFTER_SIGN_IN));

  it("refuses control characters", () => expect(safeNext("/\u0000//evil.com")).toBe(DEFAULT_AFTER_SIGN_IN));
});

describe("in-app browser detection", () => {
  it.each([
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0",
      "Instagram",
    ],
    ["Mozilla/5.0 (iPhone) Mobile/15E148 [FBAN/FBIOS;FBAV/400.0]", "Facebook"],
    ["Mozilla/5.0 (iPhone) Mobile/15E148 LinkedInApp", "LinkedIn"],
    ["Mozilla/5.0 (iPhone) Mobile/15E148 Twitter for iPhone", "X"],
    [
      "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
      "this app",
    ],
  ])("detects %s", (ua, name) => expect(inAppBrowser(ua)).toBe(name));

  it.each([
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
  ])("leaves real browsers alone: %s", (ua) => expect(inAppBrowser(ua)).toBeNull());
});

describe("proxy path checks", () => {
  it.each([
    "/dashboard",
    "/dashboard/",
    "/Dashboard",
    "/DASHBOARD/x",
    "/x/../dashboard",
    "//dashboard",
    "/./dashboard",
    "/%64ashboard",
  ])("protects %s", (path) => expect(isProtected(path)).toBe(true));
  it.each(["/", "/sign-in", "/dashboards", "/dash"])("leaves %s public", (path) =>
    expect(isProtected(path)).toBe(false),
  );
  it("normalises paths", () => {
    expect(normalizePath("/a/b/../../Dashboard//")).toBe("/dashboard");
    expect(normalizePath("/%E0%A4%A")).toBe("/%e0%a4%a");
  });
});
