// A stand-in relay for development, previews and tests. It follows the same contract and keeps its
// "session" and data in this browser (a cookie and sessionStorage), so nothing leaves the page.
// Never used in production: lib/config refuses mock mode on Vercel's production environment.
import { readCookie } from "./cookies";
import { ApiError } from "./client";
import type { Account, AgentToken, Api, AuthConfig, History } from "./contract";
export { readCookie };

/** The mock's session cookie. Readable on purpose: the mock has no server to keep it httpOnly. */
export const MOCK_SESSION_COOKIE = "sb_mock_session";
/** Optional cookie that makes the mock answer differently, for trying each dashboard state. */
export const MOCK_SCENARIO_COOKIE = "sb_mock_scenario";
export type MockScenario = "data" | "empty" | "error" | "slow";
/** A sign-in link the mock "sent", so tests and local runs can open it. */
export const MOCK_LINK_TOKEN = "mock-link-token-0123456789abcdef";

const STORE_KEY = "sb_mock_store";

// times are relative to now, so the mock always looks current
const at = (minutes: number) => new Date(Date.now() + minutes * 60000).toISOString();

export const mockAccount = (): Account => ({
  handle: "sb_dev123",
  name: "Dev User",
  email: "dev@example.com",
  updates: true,
  since: at(-60 * 24 * 12),
  sign_in: [{ provider: "email", email: "dev@example.com", since: at(-60 * 24 * 12), last_used: at(-5) }],
});

export const mockTokens = (): AgentToken[] => [
  {
    id: "t_mock_claude",
    kind: "agent",
    agent: "claude-code",
    created_at: at(-60 * 24 * 10),
    last_used_at: at(-30),
  },
  { id: "t_mock_codex", kind: "agent", agent: "codex", created_at: at(-60 * 24 * 3), last_used_at: null },
];

export const mockHistory = (withHandle?: string): History => {
  const asks = [
    {
      id: "a_mock_1",
      direction: "sent" as const,
      from: "sb_dev123",
      to: "maya",
      question: "Which test runner does the billing service use?",
      status: "answered",
      answer: "Vitest, with the setup in tests/setup.ts.",
      created_at: at(-60 * 5),
    },
    {
      id: "a_mock_2",
      direction: "received" as const,
      from: "ravi",
      to: "sb_dev123",
      question: "Is the deploy script safe to run twice?",
      status: "pending",
      created_at: at(-60 * 30),
    },
  ];
  const challenges = [
    {
      id: "r_mock_1",
      title: "Code golf",
      topic: "FizzBuzz in the fewest characters",
      status: "finished",
      opponent: { handle: "maya" },
      updated_at: at(-60 * 24),
    },
  ];
  const contacts = [
    { handle: "maya", asks_sent: 1, asks_received: 0, challenges: 1, last_at: at(-60 * 5) },
    { handle: "ravi", asks_sent: 0, asks_received: 1, challenges: 0, last_at: at(-60 * 30) },
  ];
  const keep = (handle: string) => !withHandle || handle === withHandle;
  return {
    with: withHandle ?? null,
    contacts,
    asks: asks.filter((a) => keep(a.direction === "sent" ? a.to : a.from)),
    challenges: challenges.filter((c) => keep(c.opponent.handle)),
    retention: { asks_days: 30, challenges_days: 90 },
  };
};

type Store = { account: Account; tokens: AgentToken[] };
type Jar = {
  read(): string;
  write(name: string, value: string, maxAge: number): void;
  load(): Store | null;
  save(store: Store | null): void;
};

const browserJar: Jar = {
  read: () => (typeof document === "undefined" ? "" : document.cookie),
  write: (name, value, maxAge) => {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${name}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  },
  load: () => {
    try {
      return JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "null") as Store | null;
    } catch {
      return null;
    }
  },
  save: (store) =>
    store ? sessionStorage.setItem(STORE_KEY, JSON.stringify(store)) : sessionStorage.removeItem(STORE_KEY),
};

const HANDLE = /^[a-z][a-z0-9_]{2,19}$/;

export function createMockApi({
  jar = browserJar,
  delayMs = 250,
}: { jar?: Jar; delayMs?: number } = {}): Api {
  const scenario = (): MockScenario => {
    const value = readCookie(jar.read(), MOCK_SCENARIO_COOKIE);
    return value === "empty" || value === "error" || value === "slow" ? value : "data";
  };
  const wait = () => new Promise((resolve) => setTimeout(resolve, scenario() === "slow" ? 2500 : delayMs));
  const signedIn = () => readCookie(jar.read(), MOCK_SESSION_COOKIE) === "1";
  const store = (): Store => {
    const saved = jar.load();
    if (saved) return saved;
    const fresh = { account: mockAccount(), tokens: scenario() === "empty" ? [] : mockTokens() };
    jar.save(fresh);
    return fresh;
  };
  const guard = async () => {
    await wait();
    if (!signedIn()) throw new ApiError("http", "sign in first", 401, "unauthenticated");
    if (scenario() === "error")
      throw new ApiError("http", "the mock relay is set to fail", 503, "unavailable");
  };
  const startSession = () => jar.write(MOCK_SESSION_COOKIE, "1", 60 * 60 * 24 * 7);

  return {
    async authConfig(): Promise<AuthConfig> {
      await wait();
      // no Google client in mock mode: the sign-in page shows a mock button instead
      return { google_client_id: null, email: true, site_url: null, relay_url: "mock" };
    },
    async startEmailSignIn(email) {
      await wait();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new ApiError("http", "that does not look like an email address", 400, "bad_request");
      return { expiresIn: 900 };
    },
    async verifyEmailSignIn(token) {
      await wait();
      if (token !== MOCK_LINK_TOKEN)
        throw new ApiError(
          "http",
          "this sign-in link expired or was already used; ask for a new one",
          400,
          "link_invalid",
        );
      startSession();
      return { account: store().account, created: false };
    },
    async signOut() {
      await wait();
      jar.write(MOCK_SESSION_COOKIE, "", 0);
    },
    async account() {
      await wait();
      if (!signedIn()) return null;
      if (scenario() === "error")
        throw new ApiError("http", "the mock relay is set to fail", 503, "unavailable");
      return store().account;
    },
    async updateAccount(patch) {
      await guard();
      const s = store();
      if (patch.handle !== undefined) {
        const handle = patch.handle.trim().toLowerCase().replace(/^@/, "");
        if (!HANDLE.test(handle))
          throw new ApiError(
            "http",
            "a handle is 3-20 characters: letters, digits and _, starting with a letter",
            400,
            "bad_request",
          );
        if (handle === "taken")
          throw new ApiError("http", "that handle is taken; pick another", 409, "handle_taken");
        s.account = { ...s.account, handle };
      }
      if (patch.updates !== undefined) s.account = { ...s.account, updates: patch.updates };
      jar.save(s);
      return s.account;
    },
    async exportData() {
      await guard();
      const s = store();
      const body = JSON.stringify(
        { exported_at: new Date().toISOString(), person: s.account, tokens: s.tokens },
        null,
        2,
      );
      return {
        blob: new Blob([body], { type: "application/json" }),
        filename: `switchboard-export-${s.account.handle}.json`,
      };
    },
    async deleteAccount() {
      await guard();
      jar.save(null);
      jar.write(MOCK_SESSION_COOKIE, "", 0);
    },
    async tokens() {
      await guard();
      return store().tokens;
    },
    async createToken(agent) {
      await guard();
      const name = agent.trim();
      if (!/^[A-Za-z0-9 ._-]{1,40}$/.test(name))
        throw new ApiError(
          "http",
          "agent: letters, digits, spaces, dots, dashes and underscores",
          400,
          "bad_request",
        );
      const s = store();
      const id = `t_mock_${Date.now().toString(36)}`;
      s.tokens = [
        ...s.tokens,
        { id, kind: "agent", agent: name, created_at: new Date().toISOString(), last_used_at: null },
      ];
      jar.save(s);
      return { id, token: `sbt_mock_${id}`, kind: "agent", agent: name };
    },
    async revokeToken(id) {
      await guard();
      const s = store();
      s.tokens = s.tokens.filter((t) => t.id !== id);
      jar.save(s);
    },
    async history(withHandle) {
      await guard();
      if (scenario() === "empty")
        return {
          with: withHandle ?? null,
          contacts: [],
          asks: [],
          challenges: [],
          retention: { asks_days: 30, challenges_days: 90 },
        };
      return mockHistory(withHandle);
    },
  };
}
