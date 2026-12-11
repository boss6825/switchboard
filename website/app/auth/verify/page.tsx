import type { Metadata } from "next";
import { VerifyPanel } from "@/components/auth/VerifyPanel";
import { Nav } from "@/components/ui/Nav";
import styles from "@/components/auth/SignIn.module.css";

export const metadata: Metadata = {
  title: "Signing in",
  robots: { index: false },
  referrer: "no-referrer",
};

// The emailed link lands here: /auth/verify#token=... The token is in the fragment, so it never
// reaches a server or a log; the page posts it to the relay and drops it from the address bar.
export default function VerifyPage() {
  return (
    <>
      <Nav />
      <main id="main" className={styles.page}>
        <div className={styles.card}>
          <h1 className={styles.title}>Signing you in</h1>
          <VerifyPanel />
        </div>
      </main>
    </>
  );
}
