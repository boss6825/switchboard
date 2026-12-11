"use client";

import { useEffect, useState } from "react";
import { maybeSignedIn } from "./hint";
import type { User } from "./index";

export type Session =
  | { status: "loading"; user: null }
  | { status: "signed-in"; user: User }
  | { status: "signed-out"; user: null };

/** The visitor's session in the browser. Only asks the backend when the hint cookie says it might be worth it. */
export function useSession(): Session {
  const [session, setSession] = useState<Session>({ status: "loading", user: null });
  useEffect(() => {
    let live = true;
    if (!maybeSignedIn()) {
      // a microtask, so the state never changes during the effect itself
      queueMicrotask(() => live && setSession({ status: "signed-out", user: null }));
      return () => {
        live = false;
      };
    }
    // loaded only for visitors who look signed in: the API layer and its schemas are heavy
    import("./index")
      .then(({ auth }) => auth.currentUser())
      .then(
        (user) =>
          live && setSession(user ? { status: "signed-in", user } : { status: "signed-out", user: null }),
      )
      .catch(() => live && setSession({ status: "signed-out", user: null }));
    return () => {
      live = false;
    };
  }, []);
  return session;
}
