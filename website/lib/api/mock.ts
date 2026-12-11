// A stand-in backend for development, previews and tests. It follows the same contract, and keeps
// the "session" in a cookie on this site so the proxy and server components see it like a real one.
// Never used in production: lib/config refuses mock mode on Vercel's production environment.
import {
  HINT_COOKIE,
  SESSION_COOKIE,
  type AgentStatus,
  type Api,
  type UsageItem,
  type User,
} from "./contract";
import { readCookie } from "./cookies";
export { readCookie };
import { ApiError } from "./client";

export const MOCK_SESSION = "mock-session";
/** Optional cookie that makes the mock answer differently, for trying each dashboard state. */
export const MOCK_SCENARIO_COOKIE = "sb_mock_scenario";
export type MockScenario = "data" | "empty" | "error" | "slow";

export const mockUser: User = {
  id: "user_mock_1",
  email: "dev@example.com",
  name: "Dev User",
  avatarUrl: null,
};

// times are relative to now, so the mock always looks current
const at = (minutes: number) => new Date(Date.now() + minutes * 60000).toISOString();

export const mockAgents = (): AgentStatus[] => [
  { id: "claude", name: "Claude Code", status: "connected", version: "2.4.1", lastSeenAt: at(-4) },
  { id: "codex", name: "Codex", status: "limit_reached", version: "0.98.0", lastSeenAt: at(-38) },
  { id: "cursor", name: "Cursor", status: "connected", version: "1.9.3", lastSeenAt: at(-60 * 9) },
  { id: "opencode", name: "OpenCode", status: "signed_out", version: "0.15.2", lastSeenAt: null },
  { id: "antigravity", name: "Antigravity", status: "connected", version: "1.2.0", lastSeenAt: at(-60 * 26) },
  { id: "grok", name: "Grok", status: "not_installed", version: null, lastSeenAt: null },
];

export const mockUsage = (): UsageItem[] => [
  { agentId: "claude", used: 182, limit: 225, unit: "messages", resetsAt: at(140) },
  { agentId: "codex", used: 300, limit: 300, unit: "requests", resetsAt: at(52) },
  { agentId: "cursor", used: 41, limit: 500, unit: "requests", resetsAt: at(60 * 24 * 20) },
  { agentId: "antigravity", used: 12, limit: null, unit: "requests", resetsAt: null },
];

type CookieJar = { read(): string; write(name: string, value: string, maxAge: number): void };

const browserJar: CookieJar = {
  read: () => (typeof document === "undefined" ? "" : document.cookie),
  write: (name, value, maxAge) => {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${name}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  },
};

export function createMockApi({
  jar = browserJar,
  delayMs = 250,
}: { jar?: CookieJar; delayMs?: number } = {}): Api {
  const wait = (scenario: MockScenario) =>
    new Promise((resolve) => setTimeout(resolve, scenario === "slow" ? 2500 : delayMs));
  const scenarioOf = (cookie?: string): MockScenario => {
    const value = readCookie(cookie ?? jar.read(), MOCK_SCENARIO_COOKIE);
    return value === "empty" || value === "error" || value === "slow" ? value : "data";
  };
  const signedIn = (cookie?: string) => readCookie(cookie ?? jar.read(), SESSION_COOKIE) === MOCK_SESSION;
  const guard = async (cookie?: string) => {
    const scenario = scenarioOf(cookie);
    await wait(scenario);
    if (!signedIn(cookie)) throw new ApiError("http", "Not signed in", 401, "unauthenticated");
    if (scenario === "error")
      throw new ApiError("http", "The mock backend is set to fail", 503, "unavailable");
    return scenario;
  };

  return {
    async signInWithGoogle(credential) {
      await wait("data");
      if (!credential) throw new ApiError("http", "Missing credential", 400, "bad_request");
      jar.write(SESSION_COOKIE, MOCK_SESSION, 60 * 60 * 24 * 7);
      jar.write(HINT_COOKIE, "1", 60 * 60 * 24 * 7);
      return mockUser;
    },
    async signOut() {
      await wait("data");
      jar.write(SESSION_COOKIE, "", 0);
      jar.write(HINT_COOKIE, "", 0);
    },
    async me(options) {
      const scenario = scenarioOf(options?.cookie);
      await wait(scenario);
      if (!signedIn(options?.cookie)) return null;
      if (scenario === "error")
        throw new ApiError("http", "The mock backend is set to fail", 503, "unavailable");
      return mockUser;
    },
    async agents(options) {
      return (await guard(options?.cookie)) === "empty" ? [] : mockAgents();
    },
    async usage(options) {
      return (await guard(options?.cookie)) === "empty" ? [] : mockUsage();
    },
  };
}
