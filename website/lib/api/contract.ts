// The frontend <-> relay contract. Every response is validated with these schemas before use.
// The relay is relay/ in this repo (routes in relay/src/app.mjs, account routes in
// relay/src/accounts.mjs). Human-readable version: website/API_CONTRACT.md. Keep the three in step.
//
// Extra fields from the relay are fine (zod strips them); a missing or mistyped field the site
// renders is an error, shown as the panel's error state.
import { z } from "@/lib/zod";

export { HINT_COOKIE, SESSION_COOKIE } from "./cookies";

/** ISO 8601 times as the relay writes them (Date#toISOString). Kept as strings; formatted for display. */
const time = z.string().min(1);

export const authConfigSchema = z.object({
  google_client_id: z.string().min(1).nullable(),
  email: z.boolean(),
  site_url: z.string().nullable(),
  relay_url: z.string(),
});
export type AuthConfig = z.infer<typeof authConfigSchema>;

export const signInMethodSchema = z.object({
  provider: z.string().min(1), // "google" or "email"
  email: z.string().nullable(),
  since: time.nullable(),
  last_used: time.nullable(),
});

export const accountSchema = z.object({
  handle: z.string().min(1),
  name: z.string().nullable(),
  email: z.string().nullable(),
  updates: z.boolean(),
  since: time.nullable(),
  sign_in: z.array(signInMethodSchema),
});
export type Account = z.infer<typeof accountSchema>;

export const accountResponse = z.object({
  account: accountSchema,
  links: z.number().int().nonnegative(),
  session: z.boolean(),
});
export const updateAccountResponse = z.object({ account: accountSchema });
export const emailStartResponse = z.object({
  sent: z.literal(true),
  expires_in: z.number().int().positive(),
});
export const emailVerifyResponse = z.object({ account: accountSchema, created: z.boolean() });
export const signOutResponse = z.object({ signed_out: z.literal(true) });
export const deleteAccountResponse = z.object({ deleted: z.literal(true) });

export const tokenSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1), // "agent" for the ones people make; the relay lists others too
  agent: z.string().nullable(),
  created_at: time,
  last_used_at: time.nullable(),
});
export type AgentToken = z.infer<typeof tokenSchema>;
export const tokensResponse = z.object({ tokens: z.array(tokenSchema) });

export const newTokenSchema = z.object({
  id: z.string().min(1),
  token: z.string().min(1),
  kind: z.literal("agent"),
  agent: z.string().min(1),
});
export type NewAgentToken = z.infer<typeof newTokenSchema>;

export const contactSchema = z.object({
  handle: z.string().min(1),
  asks_sent: z.number().int().nonnegative(),
  asks_received: z.number().int().nonnegative(),
  challenges: z.number().int().nonnegative(),
  last_at: time.nullable(),
});
export type Contact = z.infer<typeof contactSchema>;

export const askSchema = z.object({
  id: z.string().min(1),
  direction: z.enum(["sent", "received"]),
  from: z.string(),
  to: z.string(),
  question: z.string(),
  status: z.string(),
  answer: z.string().nullish(),
  decline_reason: z.string().nullish(),
  created_at: time,
});
export type Ask = z.infer<typeof askSchema>;

export const challengeSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  topic: z.string().nullish(),
  status: z.string(),
  opponent: z.object({ handle: z.string() }).nullish(),
  updated_at: time.nullish(),
});
export type Challenge = z.infer<typeof challengeSchema>;

export const historyResponse = z.object({
  with: z.string().nullable(),
  contacts: z.array(contactSchema),
  asks: z.array(askSchema),
  challenges: z.array(challengeSchema),
  retention: z.object({ asks_days: z.number(), challenges_days: z.number() }),
});
export type History = z.infer<typeof historyResponse>;

export const errorBody = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

/** Every endpoint the site calls, in one place. */
export const endpoints = {
  authConfig: { method: "GET", path: "/v1/auth/config", response: authConfigSchema },
  emailStart: { method: "POST", path: "/v1/auth/email/start", response: emailStartResponse },
  emailVerify: { method: "POST", path: "/v1/auth/email/verify", response: emailVerifyResponse },
  signOut: { method: "POST", path: "/v1/auth/logout", response: signOutResponse },
  account: { method: "GET", path: "/v1/account", response: accountResponse },
  updateAccount: { method: "PATCH", path: "/v1/account", response: updateAccountResponse },
  exportData: { method: "GET", path: "/v1/account/export", response: null },
  deleteAccount: { method: "DELETE", path: "/v1/account", response: deleteAccountResponse },
  tokens: { method: "GET", path: "/v1/tokens", response: tokensResponse },
  createToken: { method: "POST", path: "/v1/tokens", response: newTokenSchema },
  revokeToken: { method: "DELETE", path: "/v1/tokens/:id", response: null },
  history: { method: "GET", path: "/v1/history", response: historyResponse },
  // Google sign-in is a form post from accounts.google.com to the relay, not a call from this site:
  // see lib/auth/google.ts.
  googleRedirect: { method: "POST", path: "/auth/google", response: null },
} as const;

/** A downloaded file: the export. */
export type Download = { blob: Blob; filename: string };

/** What both the live client and the mock implement. */
export interface Api {
  /** Which sign-in methods the relay offers, and its Google client ID. */
  authConfig(): Promise<AuthConfig>;
  /** Emails a one-time sign-in link to `email`. */
  startEmailSignIn(email: string): Promise<{ expiresIn: number }>;
  /** Exchanges the emailed link's token for a session (the relay sets the httpOnly cookie). */
  verifyEmailSignIn(token: string): Promise<{ account: Account; created: boolean }>;
  signOut(): Promise<void>;
  /** The signed-in account, or null when the relay answers 401. */
  account(): Promise<Account | null>;
  updateAccount(patch: { handle?: string; updates?: boolean }): Promise<Account>;
  exportData(): Promise<Download>;
  deleteAccount(): Promise<void>;
  tokens(): Promise<AgentToken[]>;
  createToken(agent: string): Promise<NewAgentToken>;
  revokeToken(id: string): Promise<void>;
  history(withHandle?: string): Promise<History>;
}
