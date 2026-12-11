"use client";

import { ButtonLink, buttonStyles } from "@/components/ui/Button";
import { wrapped } from "@/content/site";
import { useSession } from "@/lib/auth/useSession";
import styles from "./Wrapped.module.css";

/** Signed out: sign in to start. Signed in: straight to the steps on the account page. */
export function WrappedCta() {
  const session = useSession();
  return (
    <div className={`${buttonStyles.actions} ${styles.actions}`}>
      {session.status === "signed-in" ? (
        <ButtonLink href="/dashboard" prefetch={false}>
          Open your account
        </ButtonLink>
      ) : (
        <ButtonLink href="/sign-in?next=%2Fdashboard" prefetch={false}>
          {wrapped.cta}
        </ButtonLink>
      )}
    </div>
  );
}
