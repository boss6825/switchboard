"use client";

import { api, type UsageItem } from "@/lib/api";
import { AGENTS } from "@/lib/hero/data";
import { Empty, Panel, PanelError, Skeleton } from "./Panel";
import { usePanel } from "./usePanel";
import styles from "./Dashboard.module.css";

const loadUsage = () => api.usage();
const nameOf = (id: UsageItem["agentId"]) => AGENTS.find((agent) => agent.id === id)?.name ?? id;

export function formatReset(iso: string | null, now = Date.now()): string {
  if (!iso) return "No reset time";
  const minutes = Math.round((Date.parse(iso) - now) / 60000);
  if (minutes <= 0) return "Resets now";
  if (minutes < 60) return `Resets in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Resets in ${hours} h`;
  return `Resets ${new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short" })}`;
}

export function UsageList({ items }: { items: UsageItem[] }) {
  return (
    <ul className={styles.usage}>
      {items.map((item) => {
        const share = item.limit ? Math.min(1, item.used / item.limit) : 0;
        const full = item.limit !== null && item.used >= item.limit;
        return (
          <li key={item.agentId}>
            <div className={styles.usageRow}>
              <span>{nameOf(item.agentId)}</span>
              <span className={styles.usageCount}>
                {item.used.toLocaleString("en")}
                {item.limit !== null ? ` / ${item.limit.toLocaleString("en")}` : ""} {item.unit}
              </span>
            </div>
            {item.limit !== null ? (
              <div
                className={styles.meter}
                role="meter"
                aria-label={`${nameOf(item.agentId)} usage`}
                aria-valuemin={0}
                aria-valuemax={item.limit}
                aria-valuenow={Math.min(item.used, item.limit)}
                data-full={full}
              >
                <span style={{ width: `${share * 100}%` }} />
              </div>
            ) : (
              <div className={styles.meter} aria-hidden="true" data-unknown="true" />
            )}
            <p className={styles.reset}>
              {full ? `At its limit · ${formatReset(item.resetsAt)}` : formatReset(item.resetsAt)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export function UsagePanel() {
  const [state, retry] = usePanel(loadUsage);
  return (
    <Panel title="Usage and limits" id="usage-title">
      {state.status === "loading" && <Skeleton rows={3} label="Loading usage" />}
      {state.status === "error" && <PanelError message={state.message} onRetry={retry} />}
      {state.status === "ready" &&
        (state.data.length ? (
          <UsageList items={state.data} />
        ) : (
          <Empty>No usage reported yet. It appears once your agents have run through Switchboard.</Empty>
        ))}
    </Panel>
  );
}
