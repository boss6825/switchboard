"use client";

import { useEffect, useState } from "react";
import { AccountGate } from "./AccountGate";
import { ComingSoonPanel } from "./ComingSoonPanel";
import { ProfileHeader } from "./ProfileHeader";
import { WrappedPanel } from "./WrappedPanel";
import styles from "./Dashboard.module.css";

/** Where you land after signing in: your Wrapped, and what's coming next. */
export function DashboardApp() {
  const [welcome, setWelcome] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.get("welcome") === "1") {
      queueMicrotask(() => setWelcome(true));
      history.replaceState(null, "", location.pathname);
    }
  }, []);

  return (
    <AccountGate next="/dashboard">
      {(account) => (
        <>
          <ProfileHeader account={account} link={{ href: "/dashboard/account", label: "Account details" }} />
          <div className={styles.grid}>
            <div className={styles.wide}>
              <WrappedPanel welcome={welcome} />
            </div>
            <div className={styles.wide}>
              <ComingSoonPanel />
            </div>
          </div>
        </>
      )}
    </AccountGate>
  );
}
