import type { Metadata } from "next";
import { AccountDetailsApp } from "@/components/dashboard/AccountDetailsApp";

export const metadata: Metadata = { title: "Account details", robots: { index: false } };

// A static shell: the account is loaded in the browser, which holds the relay's session cookie.
export default function AccountDetailsPage() {
  return <AccountDetailsApp />;
}
