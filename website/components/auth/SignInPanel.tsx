"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Button, GoogleIcon } from "@/components/ui/Button";
import { errorMessage } from "@/lib/api/client";
import { MOCK_LINK_TOKEN } from "@/lib/api/mock";
import { isMock, relayUrl } from "@/lib/config";
import { auth } from "@/lib/auth";
import { renderGoogleButton, signInErrorMessage } from "@/lib/auth/google";
import { rememberNext, safeNext } from "@/lib/auth/redirect";
import { inAppBrowser } from "@/lib/auth/webview";
import styles from "./SignIn.module.css";

const noop = () => () => {};

type Methods =
  { status: "loading" } | { status: "ready"; google: string | null; email: boolean } | { status: "error" };

/** The sign-in controls: Google's button (or a mock one), the email link form, and their messages. */
export function SignInPanel() {
  const router = useRouter();
  const params = useSearchParams();
  const target = safeNext(params.get("next"));
  const returnedError = params.get("error");
  const google = useRef<HTMLDivElement>(null);
  const [methods, setMethods] = useState<Methods>({ status: "loading" });
  const [error, setError] = useState(returnedError ? signInErrorMessage(returnedError) : "");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [copied, setCopied] = useState(false);
  // undefined on the server, then the app's name or null in the browser
  const webview = useSyncExternalStore(
    noop,
    () => inAppBrowser(navigator.userAgent),
    () => undefined,
  );

  // Already signed in: go straight on. Otherwise find out which methods the relay offers.
  useEffect(() => {
    let live = true;
    auth
      .currentAccount()
      .then((account) => {
        if (!live) return;
        if (account) {
          router.replace(target);
          return;
        }
        return auth.config().then((cfg) => {
          if (live) setMethods({ status: "ready", google: cfg.google_client_id, email: cfg.email });
        });
      })
      .catch(() => live && setMethods({ status: "error" }));
    return () => {
      live = false;
    };
  }, [router, target]);

  // Google's button. Remembered first: Google sends the browser back to "/", not here.
  const googleId = methods.status === "ready" ? methods.google : null;
  useEffect(() => {
    if (isMock || webview !== null || !googleId || !google.current) return;
    rememberNext(target);
    renderGoogleButton(google.current, googleId, relayUrl).catch(() =>
      setError("Couldn't load Google sign-in. Use the email link, or check your connection and reload."),
    );
  }, [googleId, webview, target]);

  async function mockGoogle() {
    setBusy(true);
    setError("");
    try {
      await auth.verifyEmailSignIn(MOCK_LINK_TOKEN);
      router.replace(target);
    } catch (e) {
      setBusy(false);
      setError(errorMessage(e, "Sign-in didn't finish. Please try again."));
    }
  }

  async function sendLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("email") as HTMLInputElement;
    const email = input.value.trim();
    if (!email) {
      setError("Type your email address first.");
      input.focus();
      return;
    }
    setBusy(true);
    setError("");
    setSentTo("");
    try {
      rememberNext(target);
      await auth.startEmailSignIn(email);
      setSentTo(email);
      input.value = "";
    } catch (e) {
      setError(errorMessage(e, "Couldn't send the link. Try again in a minute."));
    } finally {
      setBusy(false);
    }
  }

  if (methods.status === "loading") return <div className={styles.controls} aria-busy="true" />;
  if (methods.status === "error") {
    return (
      <div className={styles.controls}>
        <p className={styles.error} role="alert">
          Couldn&apos;t reach Switchboard. Check your connection and reload the page.
        </p>
      </div>
    );
  }

  const showGoogle = (isMock || Boolean(methods.google)) && webview === null;
  const showEmail = isMock || methods.email;

  return (
    <div className={styles.controls}>
      {webview && (
        <div className={styles.webview} role="note" data-testid="webview-notice">
          <p>
            Google doesn&apos;t allow signing in from inside {webview}. Use the email link below, or open this
            page in your browser (Safari or Chrome).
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
        </div>
      )}

      {showGoogle &&
        (isMock ? (
          <Button onClick={mockGoogle} disabled={busy} data-testid="mock-sign-in">
            <GoogleIcon />
            {busy ? "Signing in…" : "Continue with Google (mock)"}
          </Button>
        ) : (
          <div ref={google} className={styles.google} data-testid="google-button" />
        ))}

      {showGoogle && showEmail && (
        <p className={styles.or} aria-hidden="true">
          or
        </p>
      )}

      {showEmail && (
        <form className={styles.form} onSubmit={sendLink} noValidate>
          <label htmlFor="email" className={styles.label}>
            Email me a sign-in link
          </label>
          <div className={styles.row}>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              className={styles.input}
              required
            />
            <Button type="submit" variant="ghost" disabled={busy}>
              {busy ? "Sending…" : "Send link"}
            </Button>
          </div>
        </form>
      )}

      {!showGoogle && !showEmail && (
        <p className={styles.error} role="alert">
          Sign-in isn&apos;t available right now. Try again later.
        </p>
      )}

      <p className={styles.sent} role="status" aria-live="polite">
        {sentTo && (
          <>
            Sent. Open the link we emailed to <strong>{sentTo}</strong>. It works once, for 15 minutes.
            {isMock && (
              <>
                {" "}
                <Link href={`/auth/verify#token=${MOCK_LINK_TOKEN}`} data-testid="mock-link">
                  Open the mock link
                </Link>
              </>
            )}
          </>
        )}
      </p>
      <p className={styles.error} role="alert">
        {error}
      </p>
      {isMock && (
        <p className={styles.hint}>Mock mode: no Google account is used and no data leaves this browser.</p>
      )}
    </div>
  );
}
