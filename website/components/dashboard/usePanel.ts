"use client";

import { useCallback, useEffect, useState } from "react";

export type PanelState<T> =
  { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

type Loaded<T> = { load: () => Promise<T>; attempt: number; state: PanelState<T> };

/**
 * Loads one panel's data. `retry()` refreshes it (after a change, or Try again on an error). While a
 * refresh is on its way the current rows stay on screen; a new `load` (another person picked in the
 * history, say) shows "loading" straight away, never the previous answer under a new title.
 */
export function usePanel<T>(load: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  useEffect(() => {
    let live = true;
    load()
      .then((data) => live && setLoaded({ load, attempt, state: { status: "ready", data } }))
      .catch(
        () =>
          live &&
          setLoaded({
            load,
            attempt,
            state: { status: "error", message: "Couldn't load this. Check your connection and try again." },
          }),
      );
    return () => {
      live = false;
    };
  }, [load, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  let state: PanelState<T> = { status: "loading" };
  if (loaded && loaded.load === load) {
    if (loaded.attempt === attempt) state = loaded.state;
    // refreshing the same list: keep what is shown, unless that was an error
    else if (loaded.state.status === "ready") state = loaded.state;
  }
  return [state, retry] as const;
}
