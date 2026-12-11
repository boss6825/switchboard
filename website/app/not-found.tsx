import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/Button";
import { Nav } from "@/components/ui/Nav";
import styles from "@/components/auth/SignIn.module.css";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <>
      <Nav />
      <main id="main" className={styles.page}>
        <div className={styles.card}>
          <p className={styles.hint}>404</p>
          <h1 className={styles.title}>This page isn&apos;t plugged in.</h1>
          <p className={styles.lead}>The link may be old, or the address may have a typo.</p>
          <div className={styles.controls}>
            <ButtonLink href="/">Back to Switchboard</ButtonLink>
          </div>
        </div>
      </main>
    </>
  );
}
