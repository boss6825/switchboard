import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MOCK_LINK_TOKEN,
  MOCK_SCENARIO_COOKIE,
  MOCK_SESSION_COOKIE,
  createMockApi,
  mockAccount,
  mockHistory,
  mockTokens,
  readCookie,
  type MockScenario,
} from "@/lib/api/mock";

type Jar = NonNullable<NonNullable<Parameters<typeof createMockApi>[0]>["jar"]>;

/** An in-memory stand-in for the browser's cookies and sessionStorage. */
function memoryJar(scenario?: MockScenario) {
  const cookies: Record<string, string> = scenario ? { [MOCK_SCENARIO_COOKIE]: scenario } : {};
  let saved: ReturnType<Jar["load"]> = null;
  const jar: Jar = {
    read: () =>
      Object.entries(cookies)
        .map(([name, value]) => `${name}=${value}`)
        .join("; "),
    write: (name, value, maxAge) => {
      if (maxAge > 0) cookies[name] = value;
      else delete cookies[name];
    },
    load: () => saved && structuredClone(saved),
    save: (store) => {
      saved = store && structuredClone(store);
    },
  };
  return { jar, cookies };
}

const setup = (scenario?: MockScenario) => {
  const { jar, cookies } = memoryJar(scenario);
  return { api: createMockApi({ jar, delayMs: 0 }), cookies };
};
const signedIn = async (scenario?: MockScenario) => {
  const s = setup(scenario);
  await s.api.verifyEmailSignIn(MOCK_LINK_TOKEN);
  return s;
};

afterEach(() => vi.useRealTimers());

describe("mock relay: sign-in", () => {
  it("offers the email link and no Google client, so the site shows its mock button", async () => {
    await expect(setup().api.authConfig()).resolves.toEqual({
      google_client_id: null,
      email: true,
      site_url: null,
      relay_url: "mock",
    });
  });

  it("sends a link only to something that looks like an email address", async () => {
    const { api } = setup();
    await expect(api.startEmailSignIn("dev@example.com")).resolves.toEqual({ expiresIn: 900 });
    await expect(api.startEmailSignIn("not an email")).rejects.toMatchObject({
      kind: "http",
      status: 400,
      code: "bad_request",
    });
  });

  it("signs in with the mock link token, and only that token", async () => {
    const { api, cookies } = setup();
    await expect(api.account()).resolves.toBeNull();
    await expect(api.verifyEmailSignIn("someone-elses-token")).rejects.toMatchObject({
      status: 400,
      code: "link_invalid",
    });
    expect(cookies[MOCK_SESSION_COOKIE]).toBeUndefined();

    const { account, created } = await api.verifyEmailSignIn(MOCK_LINK_TOKEN);
    expect(created).toBe(false);
    expect(account).toMatchObject({ handle: "sb_dev123", name: "Dev User", email: "dev@example.com" });
    expect(cookies[MOCK_SESSION_COOKIE]).toBe("1");
    await expect(api.account()).resolves.toEqual(account);
  });

  it("signs out: the session cookie goes and account() is null again", async () => {
    const { api, cookies } = await signedIn();
    await api.signOut();
    expect(cookies[MOCK_SESSION_COOKIE]).toBeUndefined();
    await expect(api.account()).resolves.toBeNull();
  });

  it("answers 401 for account data when signed out", async () => {
    const { api } = setup();
    for (const call of [
      () => api.tokens(),
      () => api.history(),
      () => api.updateAccount({ updates: false }),
      () => api.createToken("codex"),
      () => api.revokeToken("t_mock_codex"),
      () => api.exportData(),
      () => api.deleteAccount(),
    ]) {
      await expect(call()).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
    }
  });
});

describe("mock relay: account settings", () => {
  it("changes the handle, normalising case, spaces and a leading @", async () => {
    const { api } = await signedIn();
    await expect(api.updateAccount({ handle: "  @New_Handle " })).resolves.toMatchObject({
      handle: "new_handle",
    });
    await expect(api.account()).resolves.toMatchObject({ handle: "new_handle" }); // kept
  });

  it.each(["ab", "1abc", "has-dash", "a".repeat(21), "_under"])("refuses the handle %s", async (handle) => {
    const { api } = await signedIn();
    await expect(api.updateAccount({ handle })).rejects.toMatchObject({ status: 400, code: "bad_request" });
    await expect(api.account()).resolves.toMatchObject({ handle: "sb_dev123" });
  });

  it('refuses "taken" as someone else\'s handle', async () => {
    const { api } = await signedIn();
    await expect(api.updateAccount({ handle: "@Taken" })).rejects.toMatchObject({
      status: 409,
      code: "handle_taken",
      message: "that handle is taken; pick another",
    });
  });

  it("turns the launch email off and on", async () => {
    const { api } = await signedIn();
    await expect(api.updateAccount({ updates: false })).resolves.toMatchObject({ updates: false });
    await expect(api.account()).resolves.toMatchObject({ updates: false, handle: "sb_dev123" });
    await expect(api.updateAccount({ updates: true })).resolves.toMatchObject({ updates: true });
  });

  it("exports the account and its tokens as one JSON file named for the handle", async () => {
    const { api } = await signedIn();
    const { blob, filename } = await api.exportData();
    expect(filename).toBe("switchboard-export-sb_dev123.json");
    expect(blob.type).toBe("application/json");
    const body = JSON.parse(await blob.text());
    expect(body.person.handle).toBe("sb_dev123");
    expect(body.tokens).toHaveLength(2);
    expect(Date.parse(body.exported_at)).not.toBeNaN();
  });

  it("deletes the account: signed out, and a new sign-in starts from scratch", async () => {
    const { api, cookies } = await signedIn();
    await api.updateAccount({ handle: "renamed" });
    await api.deleteAccount();
    expect(cookies[MOCK_SESSION_COOKIE]).toBeUndefined();
    await expect(api.account()).resolves.toBeNull();
    const { account } = await api.verifyEmailSignIn(MOCK_LINK_TOKEN);
    expect(account.handle).toBe("sb_dev123");
  });
});

describe("mock relay: agent tokens", () => {
  it("lists two agents to start with", async () => {
    const { api } = await signedIn();
    const tokens = await api.tokens();
    expect(tokens.map((t) => t.agent)).toEqual(["claude-code", "codex"]);
    expect(tokens.every((t) => t.kind === "agent")).toBe(true);
    expect(tokens[1]!.last_used_at).toBeNull();
  });

  it("makes a token, shown once, and lists it", async () => {
    const { api } = await signedIn();
    const made = await api.createToken("  cursor ");
    expect(made).toMatchObject({ kind: "agent", agent: "cursor" });
    expect(made.token).toBe(`sbt_mock_${made.id}`);
    const listed = await api.tokens();
    expect(listed.map((t) => t.agent)).toEqual(["claude-code", "codex", "cursor"]);
    expect(listed.at(-1)).not.toHaveProperty("token"); // the list never carries the secret
  });

  it.each(["", "   ", "bad/name", "x".repeat(41)])("refuses the agent name %j", async (name) => {
    const { api } = await signedIn();
    await expect(api.createToken(name)).rejects.toMatchObject({ status: 400, code: "bad_request" });
  });

  it("revokes a token", async () => {
    const { api } = await signedIn();
    await api.revokeToken("t_mock_claude");
    expect((await api.tokens()).map((t) => t.id)).toEqual(["t_mock_codex"]);
  });
});

describe("mock relay: history", () => {
  it("lists everyone, every question and every challenge", async () => {
    const { api } = await signedIn();
    const all = await api.history();
    expect(all.with).toBeNull();
    expect(all.contacts.map((c) => c.handle)).toEqual(["maya", "ravi"]);
    expect(all.asks.map((a) => a.id)).toEqual(["a_mock_1", "a_mock_2"]);
    expect(all.challenges.map((c) => c.id)).toEqual(["r_mock_1"]);
    expect(all.retention).toEqual({ asks_days: 30, challenges_days: 90 });
  });

  it("filters to one person: questions either way, and challenges against them", async () => {
    const { api } = await signedIn();
    const maya = await api.history("maya");
    expect(maya.with).toBe("maya");
    expect(maya.asks.map((a) => [a.direction, a.to])).toEqual([["sent", "maya"]]);
    expect(maya.challenges).toHaveLength(1);

    const ravi = await api.history("ravi");
    expect(ravi.asks.map((a) => [a.direction, a.from])).toEqual([["received", "ravi"]]);
    expect(ravi.challenges).toEqual([]);

    const nobody = await api.history("nobody");
    expect(nobody.asks).toEqual([]);
    expect(nobody.challenges).toEqual([]);
  });

  it("mockHistory works without the relay, too", () => {
    expect(mockHistory().asks).toHaveLength(2);
    expect(mockHistory("maya").with).toBe("maya");
  });
});

describe("mock relay: scenarios", () => {
  it("empty: no tokens and no history", async () => {
    const { api } = await signedIn("empty");
    await expect(api.tokens()).resolves.toEqual([]);
    await expect(api.history("maya")).resolves.toMatchObject({
      with: "maya",
      contacts: [],
      asks: [],
      challenges: [],
    });
    await expect(api.history()).resolves.toMatchObject({ with: null, contacts: [] });
  });

  it("error: every signed-in call fails with 503; signed out still answers null", async () => {
    const { api, cookies } = setup("error");
    await expect(api.account()).resolves.toBeNull();
    cookies[MOCK_SESSION_COOKIE] = "1";
    await expect(api.account()).rejects.toMatchObject({ status: 503, code: "unavailable" });
    await expect(api.tokens()).rejects.toMatchObject({ status: 503 });
    await expect(api.history()).rejects.toMatchObject({ status: 503 });
  });

  it("slow: answers after 2.5 seconds", async () => {
    vi.useFakeTimers();
    const { api } = setup("slow");
    let answered = false;
    void api.authConfig().then(() => (answered = true));
    await vi.advanceTimersByTimeAsync(2499);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toBe(true);
  });

  it("an unknown scenario means data", async () => {
    const { api, cookies } = await signedIn();
    cookies[MOCK_SCENARIO_COOKIE] = "chaos";
    await expect(api.tokens()).resolves.toHaveLength(2);
  });

  it("waits the configured delay by default", async () => {
    vi.useFakeTimers();
    const { jar } = memoryJar();
    const api = createMockApi({ jar });
    let answered = false;
    void api.authConfig().then(() => (answered = true));
    await vi.advanceTimersByTimeAsync(249);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toBe(true);
  });
});

describe("mock relay in the browser (cookie and sessionStorage)", () => {
  it("keeps the session in a readable cookie and the data in sessionStorage", async () => {
    const api = createMockApi({ delayMs: 0 });
    await api.verifyEmailSignIn(MOCK_LINK_TOKEN);
    expect(readCookie(document.cookie, MOCK_SESSION_COOKIE)).toBe("1");
    await api.updateAccount({ handle: "stored" });
    expect(JSON.parse(sessionStorage.getItem("sb_mock_store")!).account.handle).toBe("stored");
    // a second mock in the same tab (another component) sees the same data
    await expect(createMockApi({ delayMs: 0 }).account()).resolves.toMatchObject({ handle: "stored" });

    await api.deleteAccount();
    expect(sessionStorage.getItem("sb_mock_store")).toBeNull();
    expect(readCookie(document.cookie, MOCK_SESSION_COOKIE)).toBeUndefined();
  });

  it("starts fresh when the stored data is not JSON", async () => {
    sessionStorage.setItem("sb_mock_store", "{not json");
    document.cookie = `${MOCK_SESSION_COOKIE}=1; Path=/`;
    await expect(createMockApi({ delayMs: 0 }).account()).resolves.toEqual(
      expect.objectContaining({ handle: mockAccount().handle }),
    );
  });

  it("the fixtures are current: times are relative to now", () => {
    const [claude] = mockTokens();
    expect(Date.now() - Date.parse(claude!.last_used_at!)).toBeLessThan(60 * 60 * 1000);
  });
});
