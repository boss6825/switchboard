// The auth adapter. Pages and components use only these functions, so the mechanism behind them
// (today: the relay's session cookie, from Google or an emailed link) can change without touching
// any page.
import { api, type Account } from "@/lib/api";
import { announceSession, maybeSignedIn } from "./hint";

export type { Account };

// Bumped by every sign-in and sign-out. An account check that started before one of them answers
// for a session that no longer exists, so its answer must not overwrite the newer one.
let epoch = 0;
// One account check at a time: the nav, the hero and the page all ask on load.
let inflight: { epoch: number; promise: Promise<Account | null> } | null = null;

export const auth = {
  /** Which sign-in methods the relay offers. */
  config: () => api.authConfig(),
  /** Emails a one-time sign-in link. */
  startEmailSignIn: (email: string) => api.startEmailSignIn(email),
  /** Finishes an emailed-link sign-in; the relay sets the httpOnly cookie. */
  async verifyEmailSignIn(token: string) {
    const result = await api.verifyEmailSignIn(token);
    epoch++;
    announceSession(result.account);
    return result;
  },
  async signOut(): Promise<void> {
    try {
      await api.signOut();
    } finally {
      epoch++;
      announceSession(null);
    }
  },
  /** After the relay deleted the account (and its session). */
  forget() {
    epoch++;
    announceSession(null);
  },
  /** The current account, asked of the relay. A 401 means signed out (null). Keeps the hint in step. */
  currentAccount(): Promise<Account | null> {
    if (inflight && inflight.epoch === epoch) return inflight.promise;
    const started = epoch;
    const promise = api
      .account()
      .then((account) => {
        if (started === epoch) announceSession(account);
        return account;
      })
      .finally(() => {
        if (inflight?.promise === promise) inflight = null;
      });
    inflight = { epoch: started, promise };
    return promise;
  },
  /** See lib/auth/hint.ts. */
  maybeSignedIn,
};
