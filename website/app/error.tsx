"use client";

import { Button, ButtonLink } from "@/components/ui/Button";
import styles from "@/components/auth/SignIn.module.css";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className={styles.page}>
      <div className={styles.card}>
        <h1 className={styles.title}>Something went wrong.</h1>
        <p className={styles.lead}>It wasn&apos;t you. Try again, or go back to the home page.</p>
        <div className={styles.controls}>
          <Button onClick={reset}>Try again</Button>
          <ButtonLink href="/" variant="ghost">
            Back to Switchboard
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
