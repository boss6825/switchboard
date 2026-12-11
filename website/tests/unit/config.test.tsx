import { describe, expect, it, vi } from "vitest";
import { ConfigError, parseEnv } from "@/lib/config";

const good = { NEXT_PUBLIC_SITE_URL: "https://switchboard.example", NEXT_PUBLIC_API_MODE: "mock" };
const live = {
  ...good,
  NEXT_PUBLIC_API_MODE: "live",
  NEXT_PUBLIC_API_BASE_URL: "https://api.switchboard.example/",
  NEXT_PUBLIC_GOOGLE_CLIENT_ID: "123-abc.apps.googleusercontent.com",
};
const message = (env: Record<string, string | undefined>) => {
  try {
    parseEnv(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as Error).message;
  }
  throw new Error("expected parseEnv to throw");
};

describe("lib/config", () => {
  it("accepts a valid mock and live setup, trimming trailing slashes", () => {
    expect(parseEnv(good).NEXT_PUBLIC_API_MODE).toBe("mock");
    expect(parseEnv(live).NEXT_PUBLIC_API_BASE_URL).toBe("https://api.switchboard.example");
  });

  it("names a missing variable", () => {
    expect(message({ NEXT_PUBLIC_API_MODE: "mock" })).toMatch(/NEXT_PUBLIC_SITE_URL/);
    expect(message({ NEXT_PUBLIC_SITE_URL: "https://x.example" })).toMatch(
      /NEXT_PUBLIC_API_MODE must be "mock"/,
    );
  });

  it("rejects values that are not URLs or modes", () => {
    expect(message({ ...good, NEXT_PUBLIC_SITE_URL: "switchboard" })).toMatch(
      /NEXT_PUBLIC_SITE_URL must be a full URL/,
    );
    expect(message({ ...good, NEXT_PUBLIC_API_MODE: "prod" })).toMatch(/NEXT_PUBLIC_API_MODE/);
    expect(message({ ...live, NEXT_PUBLIC_GOOGLE_CLIENT_ID: "my-client" })).toMatch(/googleusercontent/);
  });

  it("live mode needs the API URL and the Google client ID", () => {
    const text = message({ ...good, NEXT_PUBLIC_API_MODE: "live" });
    expect(text).toMatch(/NEXT_PUBLIC_API_BASE_URL is required/);
    expect(text).toMatch(/NEXT_PUBLIC_GOOGLE_CLIENT_ID is required/);
    expect(text).toMatch(/\.env\.example/);
  });

  it("refuses mock mode on the production deployment", () => {
    expect(message({ ...good, VERCEL_ENV: "production" })).toMatch(/production/);
    expect(parseEnv({ ...good, VERCEL_ENV: "preview" }).NEXT_PUBLIC_API_MODE).toBe("mock");
  });

  it("requires https in production builds, except for localhost", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(message({ ...live, NEXT_PUBLIC_API_BASE_URL: "http://api.switchboard.example" })).toMatch(/https/);
    expect(parseEnv({ ...good, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }).NEXT_PUBLIC_SITE_URL).toBe(
      "http://localhost:3000",
    );
    vi.unstubAllEnvs();
  });

  it("stops the build: importing the config with a bad environment throws", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "nonsense");
    await expect(import("@/lib/config")).rejects.toThrow(/Invalid environment configuration/);
    vi.unstubAllEnvs();
  });
});
