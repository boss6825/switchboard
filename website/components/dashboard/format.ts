/** 2026-12-11, from an ISO time. Empty for none. Dates are shown in ISO-8601, in UTC. */
export function isoDate(value: string | null | undefined): string {
  if (!value) return "";
  const time = Date.parse(value);
  return Number.isNaN(time) ? "" : new Date(time).toISOString().slice(0, 10);
}

/** "Just now", "12 min ago", "5 h ago", then the date. */
export function formatSeen(iso: string | null, now = Date.now()): string {
  if (!iso) return "Never";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "Never";
  const minutes = Math.round((now - time) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return isoDate(iso);
}

export const providerName = (provider: string) =>
  provider === "google" ? "Google" : provider === "email" ? "Email link" : provider;
