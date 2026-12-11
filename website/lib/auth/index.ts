// The auth adapter. Pages and components use only these functions, so the mechanism behind them
// (today: Google Identity Services ID token -> backend session cookie) can change, for example to
// Auth.js, without touching any page.
import { api, type User } from "@/lib/api";
import { maybeSignedIn } from "./hint";

export type { User };

export const auth = {
  /** Exchanges the Google ID token for a session; the backend sets the httpOnly cookie. */
  signInWithGoogle: (credential: string): Promise<User> => api.signInWithGoogle(credential),
  signOut: (): Promise<void> => api.signOut(),
  /** The current user, asked of the backend. A 401 means signed out (null). */
  currentUser: (): Promise<User | null> => api.me(),
  /** See lib/auth/hint.ts. */
  maybeSignedIn,
};
