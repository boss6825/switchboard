// Typed fetch wrapper for the relay: base URL from env, cookies always sent, timeouts,
// retries on GET only, every response validated with zod, and one error type for callers.
//
// The relay's session cookie (sb_session) is set by the relay's own host and is httpOnly, so only
// the browser sends it, on these cross-origin calls with credentials: "include". This site's server
// never sees it, which is why signed-in pages check the session from the browser.
import type { z } from "zod";
import {
  accountResponse,
  authConfigSchema,
  deleteAccountResponse,
  emailStartResponse,
  emailVerifyResponse,
  errorBody,
  historyResponse,
  newTokenSchema,
  signOutResponse,
  tokensResponse,
  updateAccountResponse,
  type Api,
} from "./contract";

export type ApiErrorKind = "network" | "timeout" | "http" | "invalid_response";

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** A message for people: the relay writes lower-case sentences, so the first letter is raised. */
export function errorMessage(error: unknown, fallback = "Something went wrong. Try again."): string {
  if (!(error instanceof ApiError)) return fallback;
  if (error.kind === "network" || error.kind === "timeout")
    return "Couldn't reach Switchboard. Check your connection and try again.";
  if (error.kind === "invalid_response") return fallback;
  // no relay error body (a proxy's error page, say): the message is only the request line
  if (error.code === undefined)
    return (error.status ?? 0) >= 500 ? "Switchboard is having trouble. Try again in a minute." : fallback;
  const text = error.message.trim();
  if (!text) return fallback;
  const sentence = text[0]!.toUpperCase() + text.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

export type ClientOptions = {
  baseUrl: string;
  timeoutMs?: number;
  retries?: number; // extra attempts for GET requests
  retryDelayMs?: number; // first retry delay, doubled each time
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

type Method = "GET" | "POST" | "PATCH" | "DELETE";

type Request<T> = {
  method: Method;
  path: string;
  body?: unknown;
  schema: z.ZodType<T> | null; // null: the body is not read
  signal?: AbortSignal;
};

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

export function createClient({
  baseUrl,
  timeoutMs = 8000,
  retries = 2,
  retryDelayMs = 300,
  fetch: fetchImpl = (...args) => fetch(...args),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: ClientOptions) {
  const root = baseUrl.replace(/\/+$/, "");

  async function send(method: Method, path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new ApiError("timeout", `${method} ${path} timed out`)),
      timeoutMs,
    );
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    let response: Response;
    try {
      response = await fetchImpl(`${root}${path}`, {
        method,
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      if (controller.signal.reason instanceof ApiError) throw controller.signal.reason;
      throw new ApiError(
        "network",
        `${method} ${path} failed: ${error instanceof Error ? error.message : "network error"}`,
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
    if (!response.ok) {
      const parsed = errorBody.safeParse(await response.json().catch(() => null));
      throw new ApiError(
        "http",
        parsed.success ? parsed.data.error.message : `${method} ${path} answered ${response.status}`,
        response.status,
        parsed.success ? parsed.data.error.code : undefined,
      );
    }
    return response;
  }

  async function once<T>({ method, path, body, schema, signal }: Request<T>): Promise<T> {
    const response = await send(method, path, body, signal);
    if (schema === null) return undefined as T;
    const result = schema.safeParse(await response.json().catch(() => undefined));
    if (!result.success) {
      throw new ApiError(
        "invalid_response",
        `${method} ${path} returned data in an unexpected shape`,
        response.status,
      );
    }
    return result.data;
  }

  async function withRetries<T>(method: Method, signal: AbortSignal | undefined, run: () => Promise<T>) {
    // only GET is retried: a repeated POST could send a second email or make a second token
    const attempts = method === "GET" ? retries + 1 : 1;
    for (let attempt = 1; ; attempt++) {
      try {
        return await run();
      } catch (error) {
        const retryable =
          error instanceof ApiError &&
          (error.kind === "network" ||
            error.kind === "timeout" ||
            (error.kind === "http" && RETRYABLE.has(error.status ?? 0)));
        if (!retryable || attempt >= attempts || signal?.aborted) throw error;
        await sleep(retryDelayMs * 2 ** (attempt - 1));
      }
    }
  }

  const request = <T>(req: Request<T>) => withRetries(req.method, req.signal, () => once(req));
  /** A GET whose body is a file, not JSON. */
  const download = (path: string) => withRetries("GET", undefined, () => send("GET", path, undefined));

  return { request, download };
}

/** The file name from a Content-Disposition header, or the fallback. Never a path. */
export function filenameFrom(header: string | null, fallback: string): string {
  const name = /filename="([^"]+)"/.exec(header ?? "")?.[1];
  if (!name || /[\\/]/.test(name) || name.startsWith(".")) return fallback;
  return name;
}

/** The real relay. */
export function createLiveApi(options: ClientOptions): Api {
  const { request, download } = createClient(options);
  return {
    authConfig: () => request({ method: "GET", path: "/v1/auth/config", schema: authConfigSchema }),
    async startEmailSignIn(email) {
      const data = await request({
        method: "POST",
        path: "/v1/auth/email/start",
        body: { email },
        schema: emailStartResponse,
      });
      return { expiresIn: data.expires_in };
    },
    verifyEmailSignIn: (token) =>
      request({
        method: "POST",
        path: "/v1/auth/email/verify",
        body: { token },
        schema: emailVerifyResponse,
      }),
    async signOut() {
      await request({ method: "POST", path: "/v1/auth/logout", schema: signOutResponse });
    },
    async account() {
      try {
        return (await request({ method: "GET", path: "/v1/account", schema: accountResponse })).account;
      } catch (error) {
        if (error instanceof ApiError && error.kind === "http" && error.status === 401) return null;
        throw error;
      }
    },
    async updateAccount(patch) {
      return (
        await request({ method: "PATCH", path: "/v1/account", body: patch, schema: updateAccountResponse })
      ).account;
    },
    async exportData() {
      const response = await download("/v1/account/export");
      const blob = await response.blob();
      return {
        blob,
        filename: filenameFrom(response.headers.get("content-disposition"), "switchboard-export.json"),
      };
    },
    async deleteAccount() {
      await request({ method: "DELETE", path: "/v1/account", schema: deleteAccountResponse });
    },
    async tokens() {
      return (await request({ method: "GET", path: "/v1/tokens", schema: tokensResponse })).tokens;
    },
    createToken: (agent) =>
      request({ method: "POST", path: "/v1/tokens", body: { agent }, schema: newTokenSchema }),
    async revokeToken(id) {
      await request({ method: "DELETE", path: `/v1/tokens/${encodeURIComponent(id)}`, schema: null });
    },
    history: (withHandle) =>
      request({
        method: "GET",
        path: withHandle ? `/v1/history?with=${encodeURIComponent(withHandle)}` : "/v1/history",
        schema: historyResponse,
      }),
  };
}
