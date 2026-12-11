"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { api, errorMessage, type Account } from "@/lib/api";
import { auth } from "@/lib/auth";
import { Panel } from "./Panel";
import { NoteLine } from "./SettingsPanel";
import styles from "./Dashboard.module.css";

type Note = { kind: "ok" | "err"; text: string } | null;

/** Download everything, or delete the account. */
export function DataPanel({ account }: { account: Account }) {
  const router = useRouter();
  const [exportNote, setExportNote] = useState<Note>(null);
  const [deleteNote, setDeleteNote] = useState<Note>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmed = confirm.trim().replace(/^@/, "") === account.handle;

  async function download() {
    setExportNote({ kind: "ok", text: "Preparing…" });
    try {
      const { blob, filename } = await api.exportData();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setExportNote({ kind: "ok", text: `Downloaded ${filename}.` });
    } catch (e) {
      setExportNote({ kind: "err", text: errorMessage(e, "The export didn't finish. Try again.") });
    }
  }

  async function remove() {
    if (!confirmed) return;
    setBusy(true);
    try {
      await api.deleteAccount();
      auth.forget();
      router.replace("/?deleted=1");
    } catch (e) {
      setDeleteNote({ kind: "err", text: errorMessage(e) });
      setBusy(false);
    }
  }

  return (
    <Panel title="Your data" id="data-title">
      <p className={styles.lead}>
        Download everything we hold about you as one JSON file: your account, sign-in methods, agents,
        contacts, questions and challenges.
      </p>
      <Button variant="ghost" onClick={download}>
        Download my data
      </Button>
      <NoteLine note={exportNote} />

      <section className={styles.danger} aria-labelledby="delete-title">
        <h3 id="delete-title" className={styles.subhead}>
          Delete your account
        </h3>
        <p className={styles.lead}>
          This deletes your account, your sign-in methods, your agents&apos; tokens, your contacts, every
          question you sent or received and every challenge you started, straight away. It cannot be undone,
          and your handle becomes free for someone else.
        </p>
        <p className={styles.small}>
          In a challenge someone else started, your turns stay with it, shown as from a deleted account, until
          that challenge is deleted (at most 90 days after it ends).
        </p>
        <label htmlFor="delete-confirm" className={styles.label}>
          Type <strong>{account.handle}</strong> to confirm
        </label>
        <div className={styles.row}>
          <input
            id="delete-confirm"
            className={styles.input}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button
            type="button"
            className={styles.dangerButton}
            disabled={!confirmed || busy}
            onClick={remove}
          >
            {busy ? "Deleting…" : "Delete my account"}
          </button>
        </div>
        <NoteLine note={deleteNote} />
      </section>
    </Panel>
  );
}
