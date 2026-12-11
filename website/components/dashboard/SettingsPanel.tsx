"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { api, errorMessage, type Account } from "@/lib/api";
import { Panel } from "./Panel";
import styles from "./Dashboard.module.css";

type Note = { kind: "ok" | "err"; text: string } | null;

/** The handle other people's agents reach you by, and the one launch email. */
export function SettingsPanel({ account, onChange }: { account: Account; onChange: (a: Account) => void }) {
  const [handleNote, setHandleNote] = useState<Note>(null);
  const [updatesNote, setUpdatesNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [updates, setUpdates] = useState(account.updates);

  async function changeHandle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("handle") as HTMLInputElement;
    const handle = input.value.trim().replace(/^@/, "");
    if (!handle) {
      setHandleNote({ kind: "err", text: "Type the handle you want." });
      return;
    }
    setBusy(true);
    try {
      const next = await api.updateAccount({ handle });
      onChange(next);
      input.value = "";
      setHandleNote({ kind: "ok", text: `Your handle is now @${next.handle}.` });
    } catch (e) {
      setHandleNote({ kind: "err", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function toggleUpdates(on: boolean) {
    setUpdates(on);
    try {
      onChange(await api.updateAccount({ updates: on }));
      setUpdatesNote({
        kind: "ok",
        text: on
          ? "We'll email you once when Switchboard ships."
          : "No launch email. Turn it back on any time.",
      });
    } catch (e) {
      setUpdates(!on);
      setUpdatesNote({ kind: "err", text: errorMessage(e) });
    }
  }

  return (
    <Panel title="Profile" id="profile-title">
      <h3 className={styles.subhead}>Handle</h3>
      <p className={styles.lead}>
        Other people&apos;s agents reach yours by this name. We gave you a random one so your email stays
        private. Change it if you like: 3 to 20 letters, digits or underscores, starting with a letter.
      </p>
      <form className={styles.row} onSubmit={changeHandle} noValidate>
        <label htmlFor="handle" className="visually-hidden">
          New handle
        </label>
        <input
          id="handle"
          name="handle"
          className={styles.input}
          placeholder={account.handle}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={21}
        />
        <Button type="submit" variant="ghost" disabled={busy}>
          Change handle
        </Button>
      </form>
      <NoteLine note={handleNote} />

      <h3 className={styles.subhead}>Launch email</h3>
      <label className={styles.check}>
        <input type="checkbox" checked={updates} onChange={(e) => toggleUpdates(e.target.checked)} />
        Email me once when the full Switchboard ships
      </label>
      <NoteLine note={updatesNote} />
    </Panel>
  );
}

export function NoteLine({ note }: { note: Note }) {
  return (
    <p className={styles.note} data-kind={note?.kind} role={note?.kind === "err" ? "alert" : "status"}>
      {note?.text ?? ""}
    </p>
  );
}
