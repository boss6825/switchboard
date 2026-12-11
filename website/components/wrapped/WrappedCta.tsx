"use client";

import { ButtonLink, buttonStyles } from "@/components/ui/Button";
import { WRAPPED_PATH, WRAPPED_SIGN_IN, wrapped } from "@/content/site";
import { useSession } from "@/lib/auth/useSession";
import styles from "./Wrapped.module.css";

/** Signed out: sign in to start. Signed in: straight to the preview. */
export function WrappedCta() {
  const session = useSession();
  return (
    <div className={`${buttonStyles.actions} ${styles.actions}`}>
      <ButtonLink href={session.status === "signed-in" ? WRAPPED_PATH : WRAPPED_SIGN_IN} prefetch={false}>
        {wrapped.cta}
      </ButtonLink>
    </div>
  );
}
