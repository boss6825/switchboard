import { z } from "./zod";

/**
 * Every environment variable the site reads. All of them are public (NEXT_PUBLIC_*):
 * the frontend holds no secrets. Validated when the build starts (next.config.ts imports
 * this file), so a missing or invalid value stops the build with a clear message.
 */
const httpsInProduction = (value: string) =>
  process.env.NODE_ENV !== "production" ||
  value.startsWith("https://") ||
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value);

const origin = z
  .url({ message: "must be a full URL, like https://example.com" })
  .transform((value) => value.replace(/\/+$/, ""))
  .refine(httpsInProduction, { message: "must use https:// (http is only allowed for localhost)" });

export const envSchema = z
  .object({
    NEXT_PUBLIC_SITE_URL: origin,
    NEXT_PUBLIC_API_MODE: z.enum(["mock", "live"], {
      message: 'must be "mock" (no backend, fake data) or "live" (talks to the backend)',
    }),
    NEXT_PUBLIC_API_BASE_URL: origin.optional(),
    NEXT_PUBLIC_GOOGLE_CLIENT_ID: z
      .string()
      .regex(/^[\w-]+\.apps\.googleusercontent\.com$/, {
        message: "must be an OAuth client ID ending in .apps.googleusercontent.com",
      })
      .optional(),
    // set by Vercel; used only to refuse mock mode on the production site
    VERCEL_ENV: z.enum(["production", "preview", "development"]).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NEXT_PUBLIC_API_MODE !== "live") {
      if (env.VERCEL_ENV === "production") {
        ctx.addIssue({
          code: "custom",
          path: ["NEXT_PUBLIC_API_MODE"],
          message: 'is "mock" on the production deployment; set it to "live"',
        });
      }
      return;
    }
    if (!env.NEXT_PUBLIC_API_BASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["NEXT_PUBLIC_API_BASE_URL"],
        message: 'is required when NEXT_PUBLIC_API_MODE is "live"',
      });
    }
    if (!env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) {
      ctx.addIssue({
        code: "custom",
        path: ["NEXT_PUBLIC_GOOGLE_CLIENT_ID"],
        message: 'is required when NEXT_PUBLIC_API_MODE is "live"',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export class ConfigError extends Error {
  override name = "ConfigError";
}

/** Throws a ConfigError that names every bad variable and says how to fix it. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => `  - ${issue.path.join(".") || "env"} ${issue.message}`);
  throw new ConfigError(
    ["Invalid environment configuration:", ...lines, "See website/.env.example for every variable."].join(
      "\n",
    ),
  );
}

// Each name is written out in full so Next.js can inline it into the client bundle.
export const config = parseEnv({
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_API_MODE: process.env.NEXT_PUBLIC_API_MODE,
  NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
  NEXT_PUBLIC_GOOGLE_CLIENT_ID: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
  VERCEL_ENV: process.env.VERCEL_ENV,
});

export const isMock = config.NEXT_PUBLIC_API_MODE === "mock";
