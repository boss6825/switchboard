"use client";

import { AccountGate } from "./AccountGate";
import { DataPanel } from "./DataPanel";
import { ProfileHeader } from "./ProfileHeader";
import { SettingsPanel } from "./SettingsPanel";
import styles from "./Dashboard.module.css";

/** Account details: your handle, your data, and deleting the account. */
export function AccountDetailsApp() {
  return (
    <AccountGate next="/dashboard/account">
      {(account, update) => (
        <>
          <ProfileHeader account={account} link={{ href: "/dashboard", label: "Back to dashboard" }} />
          <div className={styles.grid}>
            <SettingsPanel account={account} onChange={update} />
            <DataPanel account={account} />
          </div>
        </>
      )}
    </AccountGate>
  );
}
