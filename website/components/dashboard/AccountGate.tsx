"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Account } from "@/lib/api";
import { auth } from "@/lib/auth";
import { PanelError, Skeleton } from "./Panel";
import styles from "./Dashboard.module.css";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; account: Account };

/**
 * Loads the signed-in account, then renders the page. The relay's session cookie is on the relay's
 * own host, so this site's server can't check it: the page asks the relay from the browser, and
 * sends anyone signed out to /sign-in, coming back to `next` afterwards.
 */
export function AccountGate({
  next,
  children,
}: {
  next: string;
  children: (account: Account, update: (account: Account) => void) => ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    auth
      .currentAccount()
      .then((account) => {
        if (!live) return;
        if (!account) router.replace(`/sign-in?next=${encodeURIComponent(next)}`);
        else setState({ status: "ready", account });
      })
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, [router, attempt, next]);

  const update = useCallback((account: Account) => setState({ status: "ready", account }), []);

  if (state.status === "loading")
    return (
      <div className={styles.page}>
        <Skeleton rows={4} label="Loading your account" />
      </div>
    );
  if (state.status === "error")
    return (
      <div className={styles.page}>
        <PanelError
          message="Couldn't load your account. Check your connection and try again."
          onRetry={() => {
            setState({ status: "loading" });
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  return <div className={styles.page}>{children(state.account, update)}</div>;
}
