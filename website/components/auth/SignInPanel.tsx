"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, GoogleIcon } from "@/components/ui/Button";
import { config, isMock } from "@/lib/config";
import { auth } from "@/lib/auth";
import { renderGoogleButton } from "@/lib/auth/google";
import { safeNext } from "@/lib/auth/redirect";
import { inAppBrowser } from "@/lib/auth/webview";
import styles from "./SignIn.module.css";

const noop = () => () => {};

/** The sign-in controls: Google's button (or a mock one), or a note for in-app browsers. */
export function SignInPanel() {
  const router = useRouter();
  const target = safeNext(useSearchParams().get("next"));
  const google = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // undefined on the server, then the app's name or null in the browser
  const webview = useSyncExternalStore(
    noop,
    () => inAppBrowser(navigator.userAgent),
    () => undefined,
  );

  async function finish(credential: string) {
    setBusy(true);
    setError("");
    try {
      await auth.signInWithGoogle(credential);
      router.replace(target);
      router.refresh();
    } catch {
      setBusy(false);
      setError("Sign-in didn't finish. Please try again.");
    }
  }

  useEffect(() => {
    if (isMock || webview !== null || !google.current || !config.NEXT_PUBLIC_GOOGLE_CLIENT_ID) return;
    renderGoogleButton(google.current, config.NEXT_PUBLIC_GOOGLE_CLIENT_ID, finish, () =>
      setError("Couldn't load Google sign-in. Check your connection and reload the page."),
    ).catch(() => setError("Couldn't load Google sign-in. Check your connection and reload the page."));
    // finish only changes with the target, which is fixed for this page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webview]);

  if (webview) {
    return (
      <div className={styles.webview} role="alert" data-testid="webview-notice">
        <p>
          Google doesn&apos;t allow signing in from inside {webview}. Open this page in your browser (Safari
          or Chrome) to continue.
        </p>
        <Button
          variant="ghost"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(location.href);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Link copied" : "Copy link"}
        </Button>
        <p className={styles.hint}>Or use your app&apos;s menu (•••) and choose “Open in browser”.</p>
      </div>
    );
  }

  return (
    <div className={styles.controls}>
      {isMock ? (
        <Button onClick={() => finish("mock-google-credential")} disabled={busy} data-testid="mock-sign-in">
          <GoogleIcon />
          {busy ? "Signing in…" : "Continue with Google (mock)"}
        </Button>
      ) : (
        <div ref={google} className={styles.google} aria-busy={busy} />
      )}
      <p className={styles.error} role="alert">
        {error}
      </p>
      {isMock && (
        <p className={styles.hint}>Mock mode: no Google account is used and no data leaves this browser.</p>
      )}
    </div>
  );
}
