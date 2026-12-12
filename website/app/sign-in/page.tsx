import { WrappedPrompt } from "@/components/wrapped/WrappedPrompt";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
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

// Static: ?next= and ?error= are read in the browser, so this page is a plain file on the CDN too.
export default function SignInPage() {
  return (
    <>
      <Nav />
      <main id="main" className={styles.page}>
        <div className={styles.card}>
          <Image className={styles.mascot} src={mascot} alt="" sizes="72px" preload />
          <h1 className={styles.title}>Sign in to Switchboard</h1>
          <p className={styles.lead}>
            Get your Wrapped, connect your agents, and see who they talked to. New here? Signing in makes your
            account.
          </p>
          <Suspense fallback={<div className={styles.controls} aria-busy="true" />}>
            <SignInPanel />
          </Suspense>
          <div style={{ marginTop: 20 }}>
            <WrappedPrompt align="center" />
          </div>
          <p className={styles.legal}>
            By signing in you agree to the <Link href="/terms">terms</Link>. We keep your email and the handle
            you pick, nothing from your machine. <Link href="/privacy">Privacy</Link>.
          </p>
        </div>
      </main>
    </>
  );
}
