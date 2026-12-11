/**
 * "Tell me when it ships", kept in this browser. Ticking the box asks the browser for permission to
 * show notifications from this site; the choice is remembered in localStorage under NOTIFY_KEY.
 * Nothing is sent to the relay.
 */
export const NOTIFY_KEY = "sb_notify_launch";

export type NotifyResult = "on" | "denied" | "unsupported";

export function notifySupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

/** Whether this browser asked to be told and still allows notifications. */
export function notifyIsOn(): boolean {
  if (!notifySupported()) return false;
  try {
    return localStorage.getItem(NOTIFY_KEY) === "1" && Notification.permission === "granted";
  } catch {
    return false;
  }
}

export async function turnNotifyOn(): Promise<NotifyResult> {
  if (!notifySupported()) return "unsupported";
  const permission =
    Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") return "denied";
  try {
    localStorage.setItem(NOTIFY_KEY, "1");
  } catch {
    // private mode: the permission still stands for this visit
  }
  return "on";
}

export function turnNotifyOff(): void {
  try {
    localStorage.removeItem(NOTIFY_KEY);
  } catch {
    // nothing stored
  }
}
