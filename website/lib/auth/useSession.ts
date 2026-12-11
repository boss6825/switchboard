"use client";

import { useEffect, useState } from "react";
import { maybeSignedIn, SESSION_EVENT } from "./hint";
import { signInPending } from "./redirect";
import type { Account } from "./index";

export type Session =
  | { status: "loading"; account: null }
  | { status: "signed-in"; account: Account }
  | { status: "signed-out"; account: null };

const from = (account: Account | null): Session =>
  account ? { status: "signed-in", account } : { status: "signed-out", account: null };

/**
 * The visitor's session in the browser. Only asks the relay when it might be worth it: the hint
 * cookie is set, or a sign-in was started from this browser in the last few minutes (Google's
 * redirect comes back before the hint exists). Follows sign-in and sign-out on the same page.
 */
export function useSession(): Session {
  const [session, setSession] = useState<Session>({ status: "loading", account: null });
  useEffect(() => {
    let live = true;
    const onChange = (event: Event) =>
      live && setSession(from((event as CustomEvent<Account | null>).detail));
    window.addEventListener(SESSION_EVENT, onChange);
    if (!maybeSignedIn() && !signInPending()) {
      // a microtask, so the state never changes during the effect itself
      queueMicrotask(() => live && setSession((s) => (s.status === "loading" ? from(null) : s)));
    } else {
      // loaded only for visitors who look signed in: the API layer and its schemas are heavy.
      // currentAccount announces its answer, which onChange picks up; errors count as signed out.
      import("./index")
        .then(({ auth }) => auth.currentAccount())
        .catch(() => live && setSession((s) => (s.status === "loading" ? from(null) : s)));
    }
    return () => {
      live = false;
      window.removeEventListener(SESSION_EVENT, onChange);
    };
  }, []);
  return session;
}
