"use client";

import { useCallback, useEffect, useState } from "react";

export type PanelState<T> =
  { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

/** Loads one panel's data, with a retry for the error state. */
export function usePanel<T>(load: () => Promise<T>) {
  const [state, setState] = useState<PanelState<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    load()
      .then((data) => live && setState({ status: "ready", data }))
      .catch(
        () =>
          live &&
          setState({ status: "error", message: "Couldn't load this. Check your connection and try again." }),
      );
    return () => {
      live = false;
    };
  }, [load, attempt]);
  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return [state, retry] as const;
}
