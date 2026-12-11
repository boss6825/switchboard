import { describe, expect, it, vi } from "vitest";
import { ApiError, createClient, createLiveApi } from "@/lib/api/client";

const user = { id: "u1", email: "a@example.com", name: "Ada", avatarUrl: null };
const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function setup(responses: (Response | Error | "hang")[]) {
  const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const next = responses.shift() ?? json(500, {});
    if (next === "hang") {
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
      );
    }
    if (next instanceof Error) throw next;
    return next;
  });
  const sleep = vi.fn(async (ms: number) => void ms);
  const api = createLiveApi({
    baseUrl: "https://api.example.com/",
    fetch: fetch as typeof globalThis.fetch,
    sleep,
    timeoutMs: 20,
  });
  return { api, fetch, sleep };
}

describe("lib/api client", () => {
  it("sends every request with credentials: include, to the base URL", async () => {
    const { api, fetch } = setup([json(200, { user }), json(200, { user }), json(204, undefined)]);
    await api.me();
    await api.signInWithGoogle("token");
    await api.signOut();
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const [url, init] of fetch.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/api\.example\.com\/(me|auth\/google|auth\/logout)$/);
      expect(init?.credentials).toBe("include");
      expect(init?.cache).toBe("no-store");
    }
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({ credential: "token" });
  });

  it("forwards cookies on server-side calls", async () => {
    const { api, fetch } = setup([json(200, { agents: [] })]);
    await api.agents({ cookie: "sb_session=abc" });
    expect((fetch.mock.calls[0]![1]!.headers as Record<string, string>).Cookie).toBe("sb_session=abc");
  });

  it("rejects a malformed response with a typed error", async () => {
    const { api } = setup([json(200, { user: { id: "u1", email: "not-an-email" } })]);
    const error = await api.me().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: "invalid_response" });
  });

  it("rejects responses that are not JSON at all", async () => {
    const { api } = setup([new Response("<html>", { status: 200 })]);
    await expect(api.usage()).rejects.toMatchObject({ kind: "invalid_response" });
  });

  it("times out, and retries a timed-out GET", async () => {
    const { api, fetch, sleep } = setup(["hang", "hang", "hang"]);
    await expect(api.agents()).rejects.toMatchObject({ kind: "timeout" });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([300, 600]);
  });

  it("retries GET on network errors and 5xx, then succeeds", async () => {
    const { api, fetch } = setup([new TypeError("offline"), json(503, {}), json(200, { items: [] })]);
    await expect(api.usage()).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("never retries POST", async () => {
    const { api, fetch } = setup([json(503, {}), json(200, { user })]);
    await expect(api.signInWithGoogle("token")).rejects.toMatchObject({ kind: "http", status: 503 });
    const signOut = setup([new TypeError("offline")]);
    await expect(signOut.api.signOut()).rejects.toMatchObject({ kind: "network" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(signOut.fetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry 4xx answers, and passes on the backend's error code", async () => {
    const { api, fetch } = setup([json(403, { error: { code: "forbidden", message: "Not allowed" } })]);
    await expect(api.agents()).rejects.toMatchObject({
      kind: "http",
      status: 403,
      code: "forbidden",
      message: "Not allowed",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("treats 401 from /me as signed out", async () => {
    const { api } = setup([json(401, { error: { code: "unauthenticated", message: "Sign in" } })]);
    await expect(api.me()).resolves.toBeNull();
  });

  it("stops when the caller aborts", async () => {
    const fetch = vi.fn(async () => {
      throw new DOMException("aborted", "AbortError");
    });
    const { request } = createClient({
      baseUrl: "https://api.example.com",
      fetch: fetch as typeof globalThis.fetch,
      sleep: async () => {},
    });
    const controller = new AbortController();
    controller.abort();
    await expect(
      request({ method: "GET", path: "/me", schema: null, options: { signal: controller.signal } }),
    ).rejects.toMatchObject({
      kind: "network",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
