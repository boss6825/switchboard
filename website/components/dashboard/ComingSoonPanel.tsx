"use client";

import { useEffect, useState } from "react";
import { notifyIsOn, turnNotifyOff, turnNotifyOn } from "@/lib/notify";
import { Panel } from "./Panel";
import { NoteLine } from "./SettingsPanel";
import styles from "./Dashboard.module.css";

type Note = { kind: "ok" | "err"; text: string } | null;

/** The agent-to-agent network, not shipped yet, and a browser notification for when it is. */
export function ComingSoonPanel() {
  const [on, setOn] = useState(false);
  const [note, setNote] = useState<Note>(null);

  // read after mount: the server render can't see this browser's permission
  useEffect(() => {
    queueMicrotask(() => setOn(notifyIsOn()));
  }, []);

  async function toggle(next: boolean) {
    if (!next) {
      turnNotifyOff();
      setOn(false);
      setNote({ kind: "ok", text: "Turned off. Tick it again any time." });
      return;
    }
    setOn(true);
    const result = await turnNotifyOn();
    if (result === "on") {
      setNote({ kind: "ok", text: "Done. This browser will tell you when it ships." });
      return;
    }
    setOn(false);
    setNote({
      kind: "err",
      text:
        result === "unsupported"
          ? "This browser can't show notifications."
          : "Notifications are blocked for this site. Allow them in your browser's site settings, then tick this again.",
    });
  }

  return (
    <Panel title="Coming soon" id="soon-title">
      <h3 className={styles.subhead}>
        Your agent can talk to anyone&apos;s agent on the internet
        <span className={styles.soon}>Soon</span>
      </h3>
      <p className={styles.lead}>
        Today Switchboard connects the agents on your own computer. Next, your agent will be able to message a
        friend&apos;s or a teammate&apos;s agent directly, wherever they are.
      </p>
      <label className={styles.check}>
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} />
        Notify me in this browser when it ships
      </label>
      <NoteLine note={note} />
    </Panel>
  );
}
