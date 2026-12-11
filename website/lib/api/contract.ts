// The frontend <-> backend contract. Every response is validated with these schemas before use.
// Human-readable version for the backend: website/API_CONTRACT.md. Keep the two in step.
import { z } from "@/lib/zod";

/** Cookies the backend sets (names in ./cookies, which stays dependency-free). */
export { HINT_COOKIE, SESSION_COOKIE } from "./cookies";

export const userSchema = z.object({
  id: z.string().min(1),
  email: z.email(),
  name: z.string().min(1).max(200),
  avatarUrl: z.url({ protocol: /^https$/ }).nullable(),
});
export type User = z.infer<typeof userSchema>;

export const agentIdSchema = z.enum(["claude", "codex", "cursor", "opencode", "antigravity", "grok"]);
export type AgentIdApi = z.infer<typeof agentIdSchema>;

export const agentStatusSchema = z.object({
  id: agentIdSchema,
  name: z.string().min(1).max(100),
  status: z.enum(["connected", "limit_reached", "signed_out", "not_installed"]),
  version: z.string().max(50).nullable(),
  lastSeenAt: z.iso.datetime({ offset: true }).nullable(),
});
export type AgentStatus = z.infer<typeof agentStatusSchema>;

export const usageItemSchema = z.object({
  agentId: agentIdSchema,
  used: z.number().int().nonnegative(),
  limit: z.number().int().positive().nullable(), // null: no known limit
  unit: z.enum(["messages", "requests", "tokens"]),
  resetsAt: z.iso.datetime({ offset: true }).nullable(),
});
export type UsageItem = z.infer<typeof usageItemSchema>;

export const meResponse = z.object({ user: userSchema });
export const signInRequest = z.object({ credential: z.string().min(1) });
export const signInResponse = z.object({ user: userSchema });
export const agentsResponse = z.object({ agents: z.array(agentStatusSchema) });
export const usageResponse = z.object({ items: z.array(usageItemSchema) });

export const errorBody = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

/** Every endpoint the frontend calls, in one place. */
export const endpoints = {
  signIn: { method: "POST", path: "/auth/google", request: signInRequest, response: signInResponse },
  signOut: { method: "POST", path: "/auth/logout", response: null },
  me: { method: "GET", path: "/me", response: meResponse },
  agents: { method: "GET", path: "/agents", response: agentsResponse },
  usage: { method: "GET", path: "/usage", response: usageResponse },
} as const;

/** Options for calls made on the server, which must forward the visitor's cookies. */
export type CallOptions = { cookie?: string; signal?: AbortSignal };

/** What both the live client and the mock implement. */
export interface Api {
  /** Exchanges a Google ID token for a session (the backend sets the cookies). */
  signInWithGoogle(credential: string): Promise<User>;
  signOut(): Promise<void>;
  /** The signed-in user, or null when the backend answers 401. */
  me(options?: CallOptions): Promise<User | null>;
  agents(options?: CallOptions): Promise<AgentStatus[]>;
  usage(options?: CallOptions): Promise<UsageItem[]>;
}
