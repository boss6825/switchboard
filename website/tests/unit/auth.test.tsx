import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, HINT_COOKIE } from "@/lib/api";
import { readCookie } from "@/lib/api/cookies";
import { mockAccount } from "@/lib/api/mock";
import { auth } from "@/lib/auth";
import { SESSION_EVENT, announceSession, maybeSignedIn, setSignedInHint } from "@/lib/auth/hint";
import { DEFAULT_AFTER_SIGN_IN, rememberNext, safeNext, signInPending, takeNext } from "@/lib/auth/redirect";
import { useSession } from "@/lib/auth/useSession";
import { inAppBrowser } from "@/lib/auth/webview";
import { deferred, hint, setHint } from "./helpers";

const account = mockAccount();

/** Every SESSION_EVENT fired during the test, by its detail. */
function sessionEvents() {
  const seen: unknown[] = [];
  const listener = (e: Event) => seen.push((e as CustomEvent).detail);
  window.addEventListener(SESSION_EVENT, listener);
  return { seen, stop: () => window.removeEventListener(SESSION_EVENT, listener) };
}

beforeEach(() => {
  // a fresh epoch, so an account check left over from another test is never shared
  auth.forget();
});

describe("hint cookie", () => {
  it("is only a hint: maybeSignedIn reads it, from a string or the page", () => {
    expect(maybeSignedIn("")).toBe(false);
    expect(maybeSignedIn(`a=b; ${HINT_COOKIE}=1`)).toBe(true);
    expect(maybeSignedIn(`${HINT_COOKIE}=0`)).toBe(false);
    expect(auth.maybeSignedIn()).toBe(false);
    setSignedInHint(true);
    expect(auth.maybeSignedIn()).toBe(true);
    setSignedInHint(false);
    expect(hint()).toBeUndefined();
  });

  it("is written for the whole site, for 30 days, SameSite=Lax", () => {
    const set = vi.spyOn(Document.prototype, "cookie", "set");
    setSignedInHint(true);
    expect(set).toHaveBeenLastCalledWith(`${HINT_COOKIE}=1; Path=/; Max-Age=2592000; SameSite=Lax`);
    setSignedInHint(false);
    expect(set).toHaveBeenLastCalledWith(`${HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`);
  });

  it("announceSession sets the hint and tells listeners who is signed in", () => {
    const events = sessionEvents();
    announceSession(account);
    expect(hint()).toBe("1");
    announceSession(null);
    expect(hint()).toBeUndefined();
    expect(events.seen).toEqual([account, null]);
    events.stop();
  });

  it("readCookie decodes values, and keeps a malformed one as it is", () => {
    expect(readCookie("a=1; b=hello%20there; c=x=y", "b")).toBe("hello there");
    expect(readCookie("a=1; c=x=y", "c")).toBe("x=y");
    expect(readCookie("bad=%E0%A4%A", "bad")).toBe("%E0%A4%A");
    expect(readCookie("a=1", "missing")).toBeUndefined();
  });
});

describe("auth adapter", () => {
  it("config and startEmailSignIn go straight to the relay", async () => {
    const config = { google_client_id: null, email: true, site_url: null, relay_url: "x" };
    vi.spyOn(api, "authConfig").mockResolvedValue(config);
    const start = vi.spyOn(api, "startEmailSignIn").mockResolvedValue({ expiresIn: 900 });
    await expect(auth.config()).resolves.toBe(config);
    await expect(auth.startEmailSignIn("a@example.com")).resolves.toEqual({ expiresIn: 900 });
    expect(start).toHaveBeenCalledWith("a@example.com");
    expect(hint()).toBeUndefined(); // sending a link signs no one in
  });

  it("verifyEmailSignIn sets the hint and announces the account", async () => {
    vi.spyOn(api, "verifyEmailSignIn").mockResolvedValue({ account, created: true });
    const events = sessionEvents();
    await expect(auth.verifyEmailSignIn("tok")).resolves.toEqual({ account, created: true });
    expect(hint()).toBe("1");
    expect(events.seen).toEqual([account]);
    events.stop();
  });

  it("a failed verify changes nothing", async () => {
    vi.spyOn(api, "verifyEmailSignIn").mockRejectedValue(new Error("link_invalid"));
    await expect(auth.verifyEmailSignIn("tok")).rejects.toThrow();
    expect(hint()).toBeUndefined();
  });

  it("signOut clears the hint, even when the relay call fails", async () => {
    setHint();
    vi.spyOn(api, "signOut").mockResolvedValue();
    await auth.signOut();
    expect(hint()).toBeUndefined();

    setHint();
    vi.spyOn(api, "signOut").mockRejectedValue(new Error("offline"));
    const events = sessionEvents();
    await expect(auth.signOut()).rejects.toThrow("offline");
    expect(hint()).toBeUndefined();
    expect(events.seen).toEqual([null]);
    events.stop();
  });

  it("forget clears the hint and announces signed out", () => {
    setHint();
    const events = sessionEvents();
    auth.forget();
    expect(hint()).toBeUndefined();
    expect(events.seen).toEqual([null]);
    events.stop();
  });

  it("currentAccount keeps the hint in step with the relay's answer", async () => {
    vi.spyOn(api, "account").mockResolvedValueOnce(account).mockResolvedValueOnce(null);
    await expect(auth.currentAccount()).resolves.toEqual(account);
    expect(hint()).toBe("1");
    await expect(auth.currentAccount()).resolves.toBeNull(); // a 401
    expect(hint()).toBeUndefined();
  });

  it("currentAccount leaves the hint alone when the relay can't be reached", async () => {
    setHint();
    vi.spyOn(api, "account").mockRejectedValue(new Error("offline"));
    await expect(auth.currentAccount()).rejects.toThrow("offline");
    expect(hint()).toBe("1");
  });

  it("concurrent checks share one request; the next check after it asks again", async () => {
    const answer = deferred<typeof account | null>();
    const ask = vi.spyOn(api, "account").mockReturnValueOnce(answer.promise).mockResolvedValueOnce(null);
    const first = auth.currentAccount();
    const second = auth.currentAccount();
    expect(second).toBe(first);
    expect(ask).toHaveBeenCalledTimes(1);
    answer.resolve(account);
    await expect(first).resolves.toEqual(account);
    await expect(auth.currentAccount()).resolves.toBeNull();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("a stale 401 that arrives after an email sign-in does not clear the new session's hint", async () => {
    const stale = deferred<null>();
    vi.spyOn(api, "account").mockReturnValueOnce(stale.promise).mockResolvedValueOnce(account);
    vi.spyOn(api, "verifyEmailSignIn").mockResolvedValue({ account, created: false });
    const events = sessionEvents();

    const check = auth.currentAccount(); // started while signed out
    await auth.verifyEmailSignIn("tok");
    expect(hint()).toBe("1");

    // a check started after the sign-in is a new request, not the stale one
    await expect(auth.currentAccount()).resolves.toEqual(account);

    stale.resolve(null);
    await expect(check).resolves.toBeNull(); // the caller still gets its answer...
    expect(hint()).toBe("1"); // ...but it does not overwrite the newer session
    expect(events.seen).toEqual([account, account]);
    events.stop();
  });

  it("a stale signed-in answer that arrives after sign-out does not set the hint again", async () => {
    setHint();
    const stale = deferred<typeof account>();
    vi.spyOn(api, "account").mockReturnValueOnce(stale.promise);
    vi.spyOn(api, "signOut").mockResolvedValue();
    const check = auth.currentAccount();
    await auth.signOut();
    stale.resolve(account);
    await check;
    expect(hint()).toBeUndefined();
  });
});

describe("useSession", () => {
  it("signed out without asking the relay, when there is no hint and no sign-in under way", async () => {
    const ask = vi.spyOn(api, "account");
    const { result } = renderHook(() => useSession());
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current).toEqual({ status: "signed-out", account: null }));
    expect(ask).not.toHaveBeenCalled();
  });

  it("with the hint: signed in when the relay knows the session", async () => {
    setHint();
    vi.spyOn(api, "account").mockResolvedValue(account);
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current).toEqual({ status: "signed-in", account }));
  });

  it("with the hint: a 401 means signed out, and the stale hint is cleared", async () => {
    setHint();
    vi.spyOn(api, "account").mockResolvedValue(null);
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.status).toBe("signed-out"));
    expect(hint()).toBeUndefined();
  });

  it("with the hint: a relay error counts as signed out", async () => {
    setHint();
    vi.spyOn(api, "account").mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.status).toBe("signed-out"));
  });

  it("asks without the hint while a Google sign-in is coming back", async () => {
    rememberNext("/dashboard");
    const ask = vi.spyOn(api, "account").mockResolvedValue(account);
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.status).toBe("signed-in"));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("the nav, the hero and the page share one request", async () => {
    setHint();
    const answer = deferred<typeof account>();
    const ask = vi.spyOn(api, "account").mockReturnValue(answer.promise);
    const hooks = [
      renderHook(() => useSession()),
      renderHook(() => useSession()),
      renderHook(() => useSession()),
    ];
    await waitFor(() => expect(ask).toHaveBeenCalled());
    answer.resolve(account);
    for (const { result } of hooks) await waitFor(() => expect(result.current.status).toBe("signed-in"));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("follows sign-in and sign-out on the same page", async () => {
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.status).toBe("signed-out"));
    act(() => announceSession(account));
    expect(result.current).toEqual({ status: "signed-in", account });
    act(() => announceSession(null));
    expect(result.current.status).toBe("signed-out");
  });

  it("stops listening once unmounted", async () => {
    const { result, unmount } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.status).toBe("signed-out"));
    unmount();
    act(() => announceSession(account));
    expect(result.current.status).toBe("signed-out");
  });
});

describe("safe redirects after sign-in", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["/#start", "/#start"],
    ["/dashboard?welcome=1", "/dashboard?welcome=1"],
    ["/a/../dashboard", "/dashboard"],
    ["/stats", "/stats"],
  ])("keeps the same-site path %s", (input, expected) => expect(safeNext(input)).toBe(expected));

  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "javascript:alert(1)",
    "http:/evil.com",
    "/%0d%0aSet-Cookie:x",
    "/%5cevil.com",
    "evil.com",
    "",
    null,
    undefined,
  ])("refuses %s", (input) => expect(safeNext(input as string)).toBe(DEFAULT_AFTER_SIGN_IN));

  it("refuses control characters", () => expect(safeNext("/\u0000//evil.com")).toBe(DEFAULT_AFTER_SIGN_IN));

  it("uses the given fallback", () => expect(safeNext("//evil.com", "/")).toBe("/"));
});

describe("remembering where to go across a sign-in", () => {
  const MINUTE = 60_000;
  const t0 = Date.parse("2026-12-12T10:00:00Z");

  it("remembers a path, and hands it out once", () => {
    expect(signInPending(t0)).toBe(false);
    rememberNext("/#wrapped", t0);
    expect(signInPending(t0 + MINUTE)).toBe(true);
    expect(takeNext(DEFAULT_AFTER_SIGN_IN, t0 + MINUTE)).toBe("/#wrapped");
    expect(signInPending(t0 + MINUTE)).toBe(false);
    expect(takeNext(DEFAULT_AFTER_SIGN_IN, t0 + MINUTE)).toBe("/dashboard");
  });

  it("forgets it after 20 minutes", () => {
    rememberNext("/stats", t0);
    expect(signInPending(t0 + 20 * MINUTE)).toBe(true);
    expect(signInPending(t0 + 20 * MINUTE + 1)).toBe(false);
    expect(takeNext("/fallback", t0 + 21 * MINUTE)).toBe("/fallback");
    expect(localStorage.getItem("sb_after_sign_in")).toBeNull(); // taking it clears it either way
  });

  it("ignores a time far in the future (a wrong clock or a planted value)", () => {
    rememberNext("/stats", t0 + 2 * MINUTE);
    expect(signInPending(t0)).toBe(false);
    rememberNext("/stats", t0 + 30_000); // a little clock skew is fine
    expect(signInPending(t0)).toBe(true);
  });

  it("never stores or returns another site", () => {
    rememberNext("https://evil.com", t0);
    expect(takeNext(DEFAULT_AFTER_SIGN_IN, t0)).toBe("/dashboard");
    // a value planted by hand is checked again when used
    localStorage.setItem("sb_after_sign_in", JSON.stringify({ next: "//evil.com", at: t0 }));
    expect(takeNext("/", t0)).toBe("/");
  });

  it.each(["{not json", "null", '"just a string"', '{"next":5,"at":1}', '{"next":"/x"}'])(
    "ignores a malformed stored value %s",
    (raw) => {
      localStorage.setItem("sb_after_sign_in", raw);
      expect(signInPending(t0)).toBe(false);
      expect(takeNext("/fallback", t0)).toBe("/fallback");
    },
  );

  it("does nothing when storage is blocked", () => {
    const blocked = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    try {
      expect(() => rememberNext("/stats")).not.toThrow();
      expect(signInPending()).toBe(false);
      expect(takeNext()).toBe("/dashboard");
    } finally {
      blocked.mockRestore(); // before setup.tsx clears storage
    }
  });

  it("defaults to now", () => {
    rememberNext("/stats");
    expect(signInPending()).toBe(true);
    expect(takeNext()).toBe("/stats");
  });
});

describe("Google Identity Services (redirect mode)", () => {
  type Google = NonNullable<typeof window.google>;
  const fakeGoogle = () => {
    const id = { initialize: vi.fn(), renderButton: vi.fn(), disableAutoSelect: vi.fn() };
    return { google: { accounts: { id } } as unknown as Google, id };
  };

  beforeEach(() => {
    vi.resetModules();
    delete window.google;
    document.head.querySelectorAll("script").forEach((s) => s.remove());
  });

  it("renders Google's button to post to the relay, with a nonce kept in a cookie", async () => {
    const { renderGoogleButton, NONCE_COOKIE } = await import("@/lib/auth/google");
    const { google, id } = fakeGoogle();
    window.google = google;
    const set = vi.spyOn(Document.prototype, "cookie", "set");
    const parent = document.createElement("div");
    await renderGoogleButton(parent, "id.apps.googleusercontent.com", "https://relay.example/");

    const options = id.initialize.mock.calls[0]![0];
    expect(options).toEqual({
      client_id: "id.apps.googleusercontent.com",
      ux_mode: "redirect",
      login_uri: "https://relay.example/auth/google",
      nonce: expect.stringMatching(/^[A-Za-z0-9_-]{32}$/),
      context: "signin",
    });
    // the same nonce goes in the cookie the relay compares it with; no Domain on localhost
    expect(set).toHaveBeenCalledWith(
      `${NONCE_COOKIE}=${options.nonce}; Path=/auth/google; Max-Age=900; SameSite=None; Secure`,
    );
    expect(id.renderButton).toHaveBeenCalledWith(
      parent,
      expect.objectContaining({ text: "continue_with", width: 320 }),
    );
  });

  it("makes a new nonce every time", async () => {
    const { googleNonce } = await import("@/lib/auth/google");
    expect(googleNonce()).not.toBe(googleNonce());
  });

  it("loads Google's script once, however many buttons ask", async () => {
    const { loadGoogle, GIS_SRC } = await import("@/lib/auth/google");
    const first = loadGoogle();
    const second = loadGoogle();
    const scripts = document.head.querySelectorAll<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]!.async).toBe(true);
    const { google } = fakeGoogle();
    window.google = google;
    scripts[0]!.onload?.(new Event("load"));
    await expect(first).resolves.toBe(google);
    await expect(second).resolves.toBe(google);
    await expect(loadGoogle()).resolves.toBe(google); // loaded: no new script
    expect(document.head.querySelectorAll(`script[src="${GIS_SRC}"]`)).toHaveLength(1);
  });

  it("reports a script that loads without Google in it", async () => {
    const { loadGoogle, GIS_SRC } = await import("@/lib/auth/google");
    const pending = loadGoogle();
    document.head.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`)!.onload?.(new Event("load"));
    await expect(pending).rejects.toThrow(/did not load/);
  });

  it("reports when Google can't be reached, and tries again next time", async () => {
    const { loadGoogle, GIS_SRC } = await import("@/lib/auth/google");
    const pending = loadGoogle();
    document.head.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`)!.onerror?.(new Event("error"));
    await expect(pending).rejects.toThrow(/Couldn't reach Google/);
    void loadGoogle().catch(() => {});
    expect(document.head.querySelectorAll(`script[src="${GIS_SRC}"]`)).toHaveLength(2);
  });

  it("forgetGoogleChoice turns off auto-select, and is safe before Google loads", async () => {
    const { forgetGoogleChoice } = await import("@/lib/auth/google");
    expect(() => forgetGoogleChoice()).not.toThrow();
    const { google, id } = fakeGoogle();
    window.google = google;
    forgetGoogleChoice();
    expect(id.disableAutoSelect).toHaveBeenCalled();
  });

  it("explains each error the relay can send back", async () => {
    const { signInErrorMessage, SIGN_IN_ERRORS } = await import("@/lib/auth/google");
    expect(signInErrorMessage("nonce")).toMatch(/another tab or took too long/);
    expect(signInErrorMessage("email_unverified")).toMatch(/verified/);
    expect(signInErrorMessage("rate_limited")).toMatch(/Too many/);
    expect(signInErrorMessage("origin")).toMatch(/didn't come from Google/);
    expect(signInErrorMessage("<script>")).toBe(SIGN_IN_ERRORS.other);
  });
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
    ["Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 musical_ly_2023", "TikTok"],
    [
      "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
      "this app",
    ],
  ])("detects %s", (ua, name) => expect(inAppBrowser(ua)).toBe(name));

  const WECHAT = "Mozilla/5.0 (iPhone) Mobile/15E148 MicroMessenger/8.0";
  it("detects WeChat as an in-app browser", () => expect(inAppBrowser(WECHAT)).not.toBeNull());
  // Known app bug: /Messenger/i is checked before WeChat's /MicroMessenger/i and matches it, so WeChat
  // users are told they are "inside Messenger". When lib/auth/webview.ts is fixed this starts passing:
  // turn it into a plain `it`.
  it("names WeChat as WeChat, not Messenger", () => expect(inAppBrowser(WECHAT)).toBe("WeChat"));

  it.each([
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
  ])("leaves real browsers alone: %s", (ua) => expect(inAppBrowser(ua)).toBeNull());
});
