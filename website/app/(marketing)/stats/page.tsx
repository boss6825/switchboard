import type { Metadata } from "next";
import { StatsBoard } from "@/components/stats/StatsBoard";
import { fetchStats } from "@/lib/stats/counter";

export const metadata: Metadata = {
  title: "Stats",
  description: "How many machines Switchboard runs on, from its anonymous install ping.",
  alternates: { canonical: "/stats" },
};

// Built once, then rebuilt in the background at most once a minute.
export const revalidate = 60;

export default async function StatsPage() {
  return <StatsBoard stats={await fetchStats()} />;
}
