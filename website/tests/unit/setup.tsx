import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// next/image renders a plain <img> in tests
vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { src, alt, ...rest } = props;
    delete rest.preload;
    delete rest.unoptimized;
    return (
      <img src={typeof src === "string" ? src : (src as { src: string }).src} alt={alt as string} {...rest} />
    );
  },
}));

// "server-only" throws outside a server component; tests import those modules directly
vi.mock("server-only", () => ({}));

afterEach(() => {
  cleanup();
  document.cookie.split(";").forEach((c) => {
    const name = c.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
  });
  // the mock relay keeps its data in sessionStorage, a pending sign-in waits in localStorage
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

/** A matchMedia stub: `matches` decides which queries are true. */
export function stubMatchMedia(matches: (query: string) => boolean) {
  const listeners = new Map<string, Set<() => void>>();
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      get matches() {
        return matches(query);
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => {
        if (!listeners.has(query)) listeners.set(query, new Set());
        listeners.get(query)!.add(fn);
      },
      removeEventListener: (_: string, fn: () => void) => listeners.get(query)?.delete(fn),
    })),
  );
  return { fire: () => listeners.forEach((set) => set.forEach((fn) => fn())) };
}
