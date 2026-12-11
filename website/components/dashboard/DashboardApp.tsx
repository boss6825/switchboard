"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Account } from "@/lib/api";
import { auth } from "@/lib/auth";
import { AgentsPanel } from "./AgentsPanel";
import { DataPanel } from "./DataPanel";
import { HistoryPanel } from "./HistoryPanel";
import { PanelError, Skeleton } from "./Panel";
import { ProfileHeader } from "./ProfileHeader";
import { SettingsPanel } from "./SettingsPanel";
import { WrappedPanel } from "./WrappedPanel";
import styles from "./Dashboard.module.css";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; account: Account };

/**
 * The signed-in area. The relay's session cookie is on the relay's own host, so this site's server
 * can't check it: the page asks the relay from the browser, and sends anyone signed out to /sign-in.
 */
export function DashboardApp() {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [welcome, setWelcome] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.get("welcome") === "1") {
      queueMicrotask(() => setWelcome(true));
      history.replaceState(null, "", location.pathname);
    }
  }, []);

  useEffect(() => {
    let live = true;
    auth
      .currentAccount()
      .then((account) => {
        if (!live) return;
        if (!account) router.replace("/sign-in?next=%2Fdashboard");
        else setState({ status: "ready", account });
      })
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, [router, attempt]);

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

  const { account } = state;
  return (
    <div className={styles.page}>
      <ProfileHeader account={account} />
      <div className={styles.grid}>
        <div className={styles.wide}>
          <WrappedPanel welcome={welcome} />
        </div>
        <SettingsPanel account={account} onChange={update} />
        <DataPanel account={account} />
        <div className={styles.wide}>
          <AgentsPanel />
        </div>
        <div className={styles.wide}>
          <HistoryPanel />
        </div>
      </div>
    </div>
  );
}
