// Shared test helpers. Not a test file itself: vitest only runs *.test.tsx.
import { vi } from "vitest";
import { api, HINT_COOKIE, type Api } from "@/lib/api";
import {
  createMockApi,
  MOCK_SCENARIO_COOKIE,
  MOCK_SESSION_COOKIE,
  readCookie,
  type MockScenario,
} from "@/lib/api/mock";

/**
 * Points every method of the app's `api` at a mock relay with no delay. Both mocks keep their state
 * in this browser (a cookie and sessionStorage), so they agree with each other. Each method becomes a
 * spy, so tests can check the calls or override one answer.
 */
export function fastMock() {
  const fast = createMockApi({ delayMs: 0 });
  for (const key of Object.keys(fast) as (keyof Api)[]) {
    vi.spyOn(api, key).mockImplementation(fast[key] as never);
  }
  return fast;
}

/** Signs the mock relay in, as following the emailed link would. */
export const mockSignedIn = () => {
  document.cookie = `${MOCK_SESSION_COOKIE}=1; Path=/`;
};

export const mockScenario = (scenario: MockScenario) => {
  document.cookie = `${MOCK_SCENARIO_COOKIE}=${scenario}; Path=/`;
};

/** The site's "maybe signed in" hint cookie. */
export const hint = () => readCookie(document.cookie, HINT_COOKIE);
export const setHint = () => {
  document.cookie = `${HINT_COOKIE}=1; Path=/`;
};

/** A promise and the functions that settle it, for answers that arrive when the test says. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Sets the address the component reads from `location`. setup.tsx puts it back to "/". */
export const visit = (url: string) => history.replaceState(null, "", url);

export const userAgent = (ua: string) =>
  Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });

export const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";
export const INSTAGRAM_UA = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0";
