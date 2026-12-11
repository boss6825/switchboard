import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError, parseEnv } from "@/lib/config";

const good = { NEXT_PUBLIC_SITE_URL: "https://switchboard.example", NEXT_PUBLIC_API_MODE: "mock" };
const live = {
  ...good,
  NEXT_PUBLIC_API_MODE: "live",
  NEXT_PUBLIC_API_BASE_URL: "https://api.switchboard.example/",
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

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("lib/config", () => {
  it("accepts a valid mock and live setup, trimming trailing slashes", () => {
    expect(parseEnv(good)).toEqual({ ...good, NEXT_PUBLIC_API_BASE_URL: undefined, VERCEL_ENV: undefined });
    expect(
      parseEnv({ ...good, NEXT_PUBLIC_SITE_URL: "https://switchboard.example//" }).NEXT_PUBLIC_SITE_URL,
    ).toBe("https://switchboard.example");
    expect(parseEnv(live).NEXT_PUBLIC_API_BASE_URL).toBe("https://api.switchboard.example");
  });

  it("live mode needs only the relay's URL: the Google client ID comes from the relay", () => {
    const parsed = parseEnv(live);
    expect(parsed.NEXT_PUBLIC_API_MODE).toBe("live");
    expect(parsed).not.toHaveProperty("NEXT_PUBLIC_GOOGLE_CLIENT_ID");
    // an old .env that still sets it is not an error, and the value is not used
    expect(parseEnv({ ...live, NEXT_PUBLIC_GOOGLE_CLIENT_ID: "anything" })).not.toHaveProperty(
      "NEXT_PUBLIC_GOOGLE_CLIENT_ID",
    );
  });

  it("live mode without the relay's URL names the variable and where to look", () => {
    const text = message({ ...good, NEXT_PUBLIC_API_MODE: "live" });
    expect(text).toMatch(/NEXT_PUBLIC_API_BASE_URL is required when NEXT_PUBLIC_API_MODE is "live"/);
    expect(text).not.toMatch(/GOOGLE/);
    expect(text).toMatch(/\.env\.example/);
  });

  it("names a missing variable", () => {
    expect(message({ NEXT_PUBLIC_API_MODE: "mock" })).toMatch(/NEXT_PUBLIC_SITE_URL/);
    expect(message({ NEXT_PUBLIC_SITE_URL: "https://x.example" })).toMatch(
      /NEXT_PUBLIC_API_MODE must be "mock"/,
    );
  });

  it("names every bad variable at once", () => {
    const text = message({ NEXT_PUBLIC_SITE_URL: "nope", NEXT_PUBLIC_API_MODE: "prod" });
    expect(text).toMatch(/NEXT_PUBLIC_SITE_URL must be a full URL/);
    expect(text).toMatch(/NEXT_PUBLIC_API_MODE/);
  });

  it("rejects values that are not URLs, modes or Vercel environments", () => {
    expect(message({ ...good, NEXT_PUBLIC_SITE_URL: "switchboard" })).toMatch(
      /NEXT_PUBLIC_SITE_URL must be a full URL/,
    );
    expect(message({ ...live, NEXT_PUBLIC_API_BASE_URL: "relay" })).toMatch(/NEXT_PUBLIC_API_BASE_URL/);
    expect(message({ ...good, VERCEL_ENV: "staging" })).toMatch(/VERCEL_ENV/);
  });

  it("refuses mock mode on the production deployment, and allows it on previews", () => {
    expect(message({ ...good, VERCEL_ENV: "production" })).toMatch(
      /NEXT_PUBLIC_API_MODE is "mock" on the production deployment/,
    );
    expect(parseEnv({ ...good, VERCEL_ENV: "preview" }).NEXT_PUBLIC_API_MODE).toBe("mock");
    expect(parseEnv({ ...live, VERCEL_ENV: "production" }).NEXT_PUBLIC_API_MODE).toBe("live");
  });

  it("requires https in production builds, except for localhost", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(message({ ...live, NEXT_PUBLIC_API_BASE_URL: "http://api.switchboard.example" })).toMatch(/https/);
    expect(message({ ...good, NEXT_PUBLIC_SITE_URL: "http://switchboard.example" })).toMatch(/https/);
    expect(parseEnv({ ...good, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }).NEXT_PUBLIC_SITE_URL).toBe(
      "http://localhost:3000",
    );
    expect(
      parseEnv({ ...live, NEXT_PUBLIC_API_BASE_URL: "http://127.0.0.1:8787" }).NEXT_PUBLIC_API_BASE_URL,
    ).toBe("http://127.0.0.1:8787");
  });

  it("stops the build: importing the config with a bad environment throws", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "nonsense");
    await expect(import("@/lib/config")).rejects.toThrow(/Invalid environment configuration/);
  });

  it("mock mode: isMock, and the production relay as the address shown with a token", async () => {
    const config = await import("@/lib/config");
    expect(config.isMock).toBe(true);
    expect(config.relayUrl).toBe("https://api.switchboard.scafffold.com");
  });

  it("live mode: talks to the configured relay", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://relay.example/");
    const config = await import("@/lib/config");
    expect(config.isMock).toBe(false);
    expect(config.relayUrl).toBe("https://relay.example");
  });
});
