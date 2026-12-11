"use client";

import Image from "next/image";
import { api, type AgentStatus } from "@/lib/api";
import { AGENTS } from "@/lib/hero/data";
import { Empty, Panel, PanelError, Skeleton } from "./Panel";
import { usePanel } from "./usePanel";
import styles from "./Dashboard.module.css";

const STATUS: Record<AgentStatus["status"], { label: string; tone: "ok" | "warn" | "off" }> = {
  connected: { label: "Connected", tone: "ok" },
  limit_reached: { label: "At its limit", tone: "warn" },
  signed_out: { label: "Signed out", tone: "off" },
  not_installed: { label: "Not installed", tone: "off" },
};

const icon = (id: AgentStatus["id"]) => AGENTS.find((agent) => agent.id === id);
const loadAgents = () => api.agents();

export function formatSeen(iso: string | null, now = Date.now()): string {
  if (!iso) return "Never";
  const minutes = Math.round((now - Date.parse(iso)) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short" });
}

export function AgentsTable({ agents }: { agents: AgentStatus[] }) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">Agent</th>
          <th scope="col">Status</th>
          <th scope="col">Version</th>
          <th scope="col">Last seen</th>
        </tr>
      </thead>
      <tbody>
        {agents.map((agent) => {
          const logo = icon(agent.id);
          const status = STATUS[agent.status];
          return (
            <tr key={agent.id}>
              <th scope="row" className={styles.agentName}>
                {logo && (
                  <span className={`${styles.logo} ${logo.mono ? styles.mono : ""}`}>
                    <Image src={logo.icon} alt="" width={18} height={18} unoptimized />
                  </span>
                )}
                {agent.name}
              </th>
              <td data-label="Status">
                <span className={styles.badge} data-tone={status.tone}>
                  {status.label}
                </span>
              </td>
              <td data-label="Version" className={styles.mono}>
                {agent.version ?? "—"}
              </td>
              <td data-label="Last seen">{formatSeen(agent.lastSeenAt)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function AgentsPanel() {
  const [state, retry] = usePanel(loadAgents);
  return (
    <Panel title="Connected agents" id="agents-title">
      {state.status === "loading" && <Skeleton rows={4} label="Loading agents" />}
      {state.status === "error" && <PanelError message={state.message} onRetry={retry} />}
      {state.status === "ready" &&
        (state.data.length ? (
          <AgentsTable agents={state.data} />
        ) : (
          <Empty>
            No agents yet. Run the install command on your computer and they&apos;ll show up here.
          </Empty>
        ))}
    </Panel>
  );
}
