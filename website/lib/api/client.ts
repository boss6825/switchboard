// Typed fetch wrapper for the backend: base URL from env, cookies always sent, timeouts,
// retries on GET only, every response validated with zod, and one error type for callers.
import type { z } from "zod";
import {
  agentsResponse,
  errorBody,
  meResponse,
  signInResponse,
  usageResponse,
  type Api,
  type CallOptions,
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

export type ClientOptions = {
  baseUrl: string;
  timeoutMs?: number;
  retries?: number; // extra attempts for GET requests
  retryDelayMs?: number; // first retry delay, doubled each time
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

type Request<T> = {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  schema: z.ZodType<T> | null; // null: no body expected (204)
  options?: CallOptions;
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

  async function once<T>({ method, path, body, schema, options }: Request<T>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new ApiError("timeout", `${method} ${path} timed out`)),
      timeoutMs,
    );
    const onAbort = () => controller.abort(options?.signal?.reason);
    options?.signal?.addEventListener("abort", onAbort, { once: true });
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
          // server-side calls forward the visitor's cookies; browsers send them by themselves
          ...(options?.cookie ? { Cookie: options.cookie } : {}),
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
      options?.signal?.removeEventListener("abort", onAbort);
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

  async function request<T>(req: Request<T>): Promise<T> {
    // POST is never retried: it could repeat a sign-in or sign-out
    const attempts = req.method === "GET" ? retries + 1 : 1;
    for (let attempt = 1; ; attempt++) {
      try {
        return await once(req);
      } catch (error) {
        const retryable =
          error instanceof ApiError &&
          (error.kind === "network" ||
            error.kind === "timeout" ||
            (error.kind === "http" && RETRYABLE.has(error.status ?? 0)));
        if (!retryable || attempt >= attempts || req.options?.signal?.aborted) throw error;
        await sleep(retryDelayMs * 2 ** (attempt - 1));
      }
    }
  }

  return { request };
}

/** The real backend. */
export function createLiveApi(options: ClientOptions): Api {
  const { request } = createClient(options);
  return {
    async signInWithGoogle(credential) {
      const data = await request({
        method: "POST",
        path: "/auth/google",
        body: { credential },
        schema: signInResponse,
      });
      return data.user;
    },
    async signOut() {
      await request({ method: "POST", path: "/auth/logout", schema: null });
    },
    async me(options) {
      try {
        return (await request({ method: "GET", path: "/me", schema: meResponse, options })).user;
      } catch (error) {
        if (error instanceof ApiError && error.kind === "http" && error.status === 401) return null;
        throw error;
      }
    },
    async agents(options) {
      return (await request({ method: "GET", path: "/agents", schema: agentsResponse, options })).agents;
    },
    async usage(options) {
      return (await request({ method: "GET", path: "/usage", schema: usageResponse, options })).items;
    },
  };
}
