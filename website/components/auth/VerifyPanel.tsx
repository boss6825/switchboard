"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/api/client";
import { auth } from "@/lib/auth";
import { takeNext } from "@/lib/auth/redirect";
import styles from "./SignIn.module.css";

type State = { status: "checking" } | { status: "done" } | { status: "error"; message: string };

/** Posts the emailed link's token to the relay once, then moves on. */
export function VerifyPanel() {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "checking" });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // a link works once: never post it twice (React may run effects twice)
    started.current = true;
    const token = new URLSearchParams(location.hash.slice(1)).get("token");
    history.replaceState(null, "", location.pathname); // keep the token out of history and screenshots
    if (!token) {
      queueMicrotask(() =>
        setState({ status: "error", message: "This link has no sign-in code. Ask for a new link." }),
      );
      return;
    }
    auth
      .verifyEmailSignIn(token)
      .then(({ created }) => {
        setState({ status: "done" });
        const next = takeNext();
        router.replace(created && next === "/dashboard" ? "/dashboard?welcome=1" : next);
      })
      .catch((e) => setState({ status: "error", message: errorMessage(e, "That link didn't work.") }));
  }, [router]);

  return (
    <div className={styles.controls}>
      {state.status === "checking" && (
        <p className={styles.lead} role="status">
          Checking your link…
        </p>
      )}
      {state.status === "done" && (
        <p className={styles.sent} role="status">
          Signed in. Taking you to the next step…
        </p>
      )}
      {state.status === "error" && (
        <>
          <p className={styles.error} role="alert">
            {state.message}
          </p>
          <Link className={styles.lead} href="/sign-in">
            Get a new sign-in link
          </Link>
        </>
      )}
    </div>
  );
}
