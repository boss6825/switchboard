import type { Metadata } from "next";
import { DashboardApp } from "@/components/dashboard/DashboardApp";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

// A static shell: the account is loaded in the browser, which holds the relay's session cookie.
export default function DashboardPage() {
  return <DashboardApp />;
}
