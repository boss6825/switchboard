"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { api, errorMessage, type Account } from "@/lib/api";
import { Panel } from "./Panel";
import styles from "./Dashboard.module.css";

type Note = { kind: "ok" | "err"; text: string } | null;

/** Your public name on Switchboard. */
export function SettingsPanel({ account, onChange }: { account: Account; onChange: (a: Account) => void }) {
  const [handleNote, setHandleNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);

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

  return (
    <Panel title="Handle" id="profile-title">
      <p className={styles.lead}>
        Your public name on Switchboard. We picked a random one so your email stays private. You can change
        it: 3 to 20 letters, numbers or underscores, starting with a letter.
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
