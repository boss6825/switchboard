import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import mascot from "@/app/_assets/mascot.png";
import { SignInPanel } from "@/components/auth/SignInPanel";
import { Nav } from "@/components/ui/Nav";
import styles from "@/components/auth/SignIn.module.css";

export const metadata: Metadata = {
  title: "Sign in",
  alternates: { canonical: "/sign-in" },
  robots: { index: false },
};

// Static: ?next= is read in the browser, so this page is a plain file on the CDN too.
export default function SignInPage() {
  return (
    <>
      <Nav />
      <main id="main" className={styles.page}>
        <div className={styles.card}>
          <Image className={styles.mascot} src={mascot} alt="" sizes="72px" preload />
          <h1 className={styles.title}>Sign in to Switchboard</h1>
          <p className={styles.lead}>
            Use your Google account to get the install command and see your agents.
          </p>
          <Suspense fallback={<div className={styles.controls} aria-busy="true" />}>
            <SignInPanel />
          </Suspense>
          <p className={styles.legal}>We only see your name, email address and profile picture.</p>
        </div>
      </main>
    </>
  );
}
