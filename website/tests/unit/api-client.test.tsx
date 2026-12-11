import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createClient, createLiveApi, errorMessage, filenameFrom } from "@/lib/api/client";

const account = {
  handle: "ada",
  name: "Ada",
  email: "ada@example.com",
  updates: true,
  since: "2026-12-01T00:00:00.000Z",
  sign_in: [{ provider: "google", email: "ada@example.com", since: null, last_used: null }],
};
const token = {
  id: "t1",
  kind: "agent",
  agent: "codex",
  created_at: "2026-12-01T00:00:00.000Z",
  last_used_at: null,
};
const history = {
  with: null,
  contacts: [],
  asks: [],
  challenges: [],
  retention: { asks_days: 30, challenges_days: 90 },
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
const relayError = (status: number, code: string, message: string) =>
  json(status, { error: { code, message } });

type Answer = Response | Error | "hang";

function setup(responses: Answer[], timeoutMs = 20) {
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
    baseUrl: "https://relay.example/",
    fetch: fetch as typeof globalThis.fetch,
    sleep,
    timeoutMs,
  });
  const call = (i: number) => ({
    url: String(fetch.mock.calls[i]![0]),
    init: fetch.mock.calls[i]![1]!,
  });
  return { api, fetch, sleep, call };
}

afterEach(() => vi.unstubAllGlobals());

describe("lib/api client: requests", () => {
  it("sends every request to the relay with its cookie, never cached, asking for JSON", async () => {
    const { api, fetch, call } = setup([json(200, { account, links: 0, session: true })]);
    await expect(api.account()).resolves.toEqual(account);
    expect(fetch).toHaveBeenCalledTimes(1);
    const { url, init } = call(0);
    expect(url).toBe("https://relay.example/v1/account"); // the trailing slash on the base URL is dropped
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(init.cache).toBe("no-store");
    expect(init.headers).toEqual({ Accept: "application/json" }); // no body, no Content-Type
    expect(init.body).toBeUndefined();
  });

  it("each method calls its endpoint with the right verb and JSON body", async () => {
    const { api, call } = setup([
      json(200, {
        google_client_id: "id.apps.googleusercontent.com",
        email: true,
        site_url: null,
        relay_url: "x",
      }),
      json(200, { sent: true, expires_in: 900 }),
      json(200, { account, created: true }),
      json(200, { signed_out: true }),
      json(200, { account: { ...account, handle: "ada2" } }),
      json(200, { deleted: true }),
      json(200, { tokens: [token] }),
      json(201, { id: "t2", token: "sbt_secret", kind: "agent", agent: "cursor" }),
      new Response(null, { status: 204 }),
      json(200, history),
      json(200, { ...history, with: "maya" }),
    ]);

    await expect(api.authConfig()).resolves.toMatchObject({
      google_client_id: "id.apps.googleusercontent.com",
    });
    await expect(api.startEmailSignIn("ada@example.com")).resolves.toEqual({ expiresIn: 900 });
    await expect(api.verifyEmailSignIn("link-token")).resolves.toEqual({ account, created: true });
    await expect(api.signOut()).resolves.toBeUndefined();
    await expect(api.updateAccount({ handle: "ada2" })).resolves.toMatchObject({ handle: "ada2" });
    await expect(api.deleteAccount()).resolves.toBeUndefined();
    await expect(api.tokens()).resolves.toEqual([token]);
    await expect(api.createToken("cursor")).resolves.toMatchObject({ token: "sbt_secret" });
    await expect(api.revokeToken("t/1 x")).resolves.toBeUndefined();
    await expect(api.history()).resolves.toMatchObject({ with: null });
    await expect(api.history("maya & co")).resolves.toMatchObject({ with: "maya" });

    const sent = [...Array(11).keys()].map((i) => {
      const { url, init } = call(i);
      return [
        init.method,
        url.replace("https://relay.example", ""),
        init.body && JSON.parse(String(init.body)),
      ];
    });
    expect(sent).toEqual([
      ["GET", "/v1/auth/config", undefined],
      ["POST", "/v1/auth/email/start", { email: "ada@example.com" }],
      ["POST", "/v1/auth/email/verify", { token: "link-token" }],
      ["POST", "/v1/auth/logout", undefined],
      ["PATCH", "/v1/account", { handle: "ada2" }],
      ["DELETE", "/v1/account", undefined],
      ["GET", "/v1/tokens", undefined],
      ["POST", "/v1/tokens", { agent: "cursor" }],
      ["DELETE", "/v1/tokens/t%2F1%20x", undefined], // the id is encoded into the path
      ["GET", "/v1/history", undefined],
      ["GET", "/v1/history?with=maya%20%26%20co", undefined],
    ]);
    expect((call(1).init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("uses the global fetch and a real timer when none are passed in", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(json(200, { tokens: [] }));
    vi.stubGlobal("fetch", fetch);
    const api = createLiveApi({ baseUrl: "https://relay.example", retryDelayMs: 1 });
    await expect(api.tokens()).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("lib/api client: account()", () => {
  it("answers null on 401: signed out is not an error", async () => {
    const { api } = setup([relayError(401, "unauthenticated", "sign in first")]);
    await expect(api.account()).resolves.toBeNull();
  });

  it("throws on other errors, with the relay's code and message", async () => {
    const { api, fetch } = setup([relayError(403, "forbidden", "not for you")]);
    await expect(api.account()).rejects.toMatchObject({
      name: "ApiError",
      kind: "http",
      status: 403,
      code: "forbidden",
      message: "not for you",
    });
    expect(fetch).toHaveBeenCalledTimes(1); // 4xx is not retried
  });

  it("rejects a malformed account as invalid_response, not as signed out", async () => {
    const { api } = setup([json(200, { account: { handle: "" }, links: 0, session: true })]);
    const error = await api.account().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: "invalid_response", status: 200 });
  });

  it("rejects a body that is not JSON at all", async () => {
    const { api } = setup([new Response("<html>", { status: 200 })]);
    await expect(api.tokens()).rejects.toMatchObject({ kind: "invalid_response" });
  });
});

describe("lib/api client: retries and timeouts", () => {
  it("retries a GET on network errors and 5xx, backing off, then succeeds", async () => {
    const { api, fetch, sleep } = setup([
      new TypeError("offline"),
      json(503, {}),
      json(200, { tokens: [token] }),
    ]);
    await expect(api.tokens()).resolves.toEqual([token]);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([300, 600]);
  });

  it.each([408, 429, 500, 502, 504])("retries a GET answered %i", async (status) => {
    const { api, fetch } = setup([json(status, {}), json(200, history)]);
    await expect(api.history()).resolves.toMatchObject({ contacts: [] });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("gives up after the last retry and throws the last error", async () => {
    const { api, fetch } = setup([
      json(503, {}),
      json(503, {}),
      relayError(503, "unavailable", "down for a bit"),
    ]);
    await expect(api.tokens()).rejects.toMatchObject({ status: 503, code: "unavailable" });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("times out, and retries a timed-out GET", async () => {
    const { api, fetch, sleep } = setup(["hang", "hang", "hang"]);
    const error = await api.tokens().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: "timeout", message: "GET /v1/tokens timed out" });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["POST", (api: ReturnType<typeof setup>["api"]) => api.createToken("codex")],
    ["POST", (api: ReturnType<typeof setup>["api"]) => api.startEmailSignIn("a@example.com")],
    ["PATCH", (api: ReturnType<typeof setup>["api"]) => api.updateAccount({ updates: false })],
    ["DELETE", (api: ReturnType<typeof setup>["api"]) => api.deleteAccount()],
    ["DELETE", (api: ReturnType<typeof setup>["api"]) => api.revokeToken("t1")],
  ])("never retries %s, even on a retryable failure", async (_method, run) => {
    for (const failure of [json(503, {}), new TypeError("offline"), "hang" as const]) {
      const { api, fetch, sleep } = setup([failure, json(200, {})]);
      await expect(run(api)).rejects.toBeInstanceOf(ApiError);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    }
  });

  it("does not retry 4xx answers", async () => {
    const { api, fetch } = setup([relayError(404, "not_found", "no live token with that id")]);
    await expect(api.revokeToken("t9")).rejects.toMatchObject({ status: 404, code: "not_found" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("an error without the relay's JSON body still says what failed", async () => {
    const { api } = setup([new Response("Bad gateway", { status: 400 })]);
    await expect(api.createToken("codex")).rejects.toMatchObject({
      kind: "http",
      status: 400,
      code: undefined,
      message: "POST /v1/tokens answered 400",
    });
  });
});

describe("lib/api client: the caller's abort signal", () => {
  it("a signal aborted before the call is not retried", async () => {
    const fetch = vi.fn(async () => {
      throw new DOMException("aborted", "AbortError");
    });
    const { request } = createClient({
      baseUrl: "https://relay.example",
      fetch: fetch as typeof globalThis.fetch,
      sleep: async () => {},
    });
    const controller = new AbortController();
    controller.abort();
    await expect(
      request({ method: "GET", path: "/v1/tokens", schema: null, signal: controller.signal }),
    ).rejects.toMatchObject({ kind: "network" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("aborting mid-request cancels it and stops retrying", async () => {
    const fetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
        ),
    );
    const { request } = createClient({
      baseUrl: "https://relay.example",
      fetch: fetch as typeof globalThis.fetch,
      sleep: async () => {},
      timeoutMs: 10_000,
    });
    const controller = new AbortController();
    const pending = request({ method: "GET", path: "/v1/tokens", schema: null, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: "network" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("lib/api client: the export download", () => {
  it("returns the file and the relay's file name, retrying like any GET", async () => {
    const { api, fetch, call } = setup([
      json(502, {}),
      new Response('{"person":{}}', {
        status: 200,
        headers: { "content-disposition": 'attachment; filename="switchboard-export-ada.json"' },
      }),
    ]);
    const { blob, filename } = await api.exportData();
    expect(filename).toBe("switchboard-export-ada.json");
    expect(await blob.text()).toBe('{"person":{}}');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(call(1).url).toBe("https://relay.example/v1/account/export");
  });

  it("falls back to a safe name when the header is missing", async () => {
    const { api } = setup([new Response("{}", { status: 200 })]);
    await expect(api.exportData()).resolves.toMatchObject({ filename: "switchboard-export.json" });
  });

  it("passes on a relay error", async () => {
    const { api } = setup([relayError(401, "unauthenticated", "sign in first")]);
    await expect(api.exportData()).rejects.toMatchObject({ status: 401, message: "sign in first" });
  });
});

describe("filenameFrom", () => {
  it.each([
    ['attachment; filename="switchboard-export-ada.json"', "switchboard-export-ada.json"],
    ['inline; filename="a b.json"; size=3', "a b.json"],
    [null, "fallback.json"],
    ["", "fallback.json"],
    ["attachment", "fallback.json"],
    ['attachment; filename="../../etc/passwd"', "fallback.json"],
    ['attachment; filename="dir/file.json"', "fallback.json"],
    ['attachment; filename="C:\\\\evil.json"', "fallback.json"],
    ['attachment; filename=".bashrc"', "fallback.json"],
  ])("%s -> %s", (header, expected) => expect(filenameFrom(header, "fallback.json")).toBe(expected));
});

describe("errorMessage", () => {
  it("raises the relay's lower-case sentence and ends it with a full stop", () => {
    expect(
      errorMessage(new ApiError("http", "that handle is taken; pick another", 409, "handle_taken")),
    ).toBe("That handle is taken; pick another.");
    expect(errorMessage(new ApiError("http", "  already a sentence!  ", 400, "bad"))).toBe(
      "Already a sentence!",
    );
    expect(errorMessage(new ApiError("http", "is it?", 400, "bad"))).toBe("Is it?");
  });

  it("an answer without the relay's error body never shows the request line", () => {
    expect(errorMessage(new ApiError("http", "POST /v1/tokens answered 502", 502))).toBe(
      "Switchboard is having trouble. Try again in a minute.",
    );
    expect(errorMessage(new ApiError("http", "POST /v1/tokens answered 400", 400), "Custom.")).toBe(
      "Custom.",
    );
  });

  it("a connection problem gets one plain message", () => {
    for (const kind of ["network", "timeout"] as const) {
      expect(errorMessage(new ApiError(kind, "GET /v1/tokens failed: offline"))).toBe(
        "Couldn't reach Switchboard. Check your connection and try again.",
      );
    }
  });

  it("falls back for anything it can't explain", () => {
    expect(errorMessage(new Error("boom"))).toBe("Something went wrong. Try again.");
    expect(errorMessage("boom", "Custom.")).toBe("Custom.");
    expect(errorMessage(new ApiError("invalid_response", "GET /v1/x returned data", 200), "Custom.")).toBe(
      "Custom.",
    );
    expect(errorMessage(new ApiError("http", "   ", 500, "internal"), "Custom.")).toBe("Custom.");
  });
});
