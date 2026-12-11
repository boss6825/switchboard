import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AgentsPanel } from "@/components/dashboard/AgentsPanel";
import { Panel } from "@/components/dashboard/Panel";
import { ProfileHeader } from "@/components/dashboard/ProfileHeader";
import { UsagePanel } from "@/components/dashboard/UsagePanel";
import { CopyCommand } from "@/components/ui/CopyCommand";
import { INSTALL_COMMAND } from "@/content/site";
import { getSessionUser } from "@/lib/auth/session";
import styles from "@/components/dashboard/Dashboard.module.css";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

export default async function DashboardPage() {
  // the proxy only checks that a session cookie exists; this asks the backend whether it is valid
  const user = await getSessionUser();
  if (!user) redirect("/sign-in?next=%2Fdashboard");
  return (
    <div className={styles.page}>
      <ProfileHeader user={user} />
      <div className={styles.grid}>
        <div>
          <Panel title="Install" id="install-title">
            <p className={styles.lead}>
              Run this in your computer&apos;s terminal. It sets Switchboard up for every agent it finds.
            </p>
            <div className={styles.install}>
              <CopyCommand command={INSTALL_COMMAND} />
            </div>
          </Panel>
        </div>
        <div>
          <UsagePanel />
        </div>
        <div className={styles.wide}>
          <AgentsPanel />
        </div>
      </div>
    </div>
  );
}
