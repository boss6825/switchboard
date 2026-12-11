"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { signInPending, takeNext } from "@/lib/auth/redirect";
import styles from "./SignInReturn.module.css";

/**
 * Runs on the landing page, where the relay sends the browser after Google sign-in:
 * "/?new=1" for a new account, "/" for a returning one, "/?signin_error=<code>" when it failed.
 * Also shows the note after an account is deleted ("/?deleted=1").
 */
export function SignInReturn() {
  const router = useRouter();
  const [note, setNote] = useState("");

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const error = query.get("signin_error");
    const created = query.get("new") === "1";
    if (query.get("deleted") === "1")
      queueMicrotask(() => setNote("Your account and everything in it is deleted."));
    if (query.has("signin_error") || query.has("new") || query.has("deleted"))
      history.replaceState(null, "", location.pathname + location.hash);

    if (error) {
      router.replace(`/sign-in?error=${encodeURIComponent(error)}`);
      return;
    }
    if (!created && !signInPending()) return;
    let live = true;
    import("@/lib/auth")
      .then(({ auth }) => auth.currentAccount())
      .then((account) => {
        if (!live || !account) return;
        const next = takeNext();
        router.replace(created && next === "/dashboard" ? "/dashboard?welcome=1" : next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [router]);

  if (!note) return null;
  return (
    <p className={styles.note} role="status">
      {note}
    </p>
  );
}
