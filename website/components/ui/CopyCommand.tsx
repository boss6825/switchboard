"use client";

import { useEffect, useId, useRef, useState } from "react";
import { copyMessages } from "@/content/site";
import styles from "./CopyCommand.module.css";

/** Phones, tablets and other touch-first devices, where the command is pasted on a computer later. */
export const PHONE_QUERY = "(max-width: 600px), (pointer: coarse)";
export const FEEDBACK_MS = 2000;

type State = "idle" | "copied" | "fallback";

/** The install command with a Copy button. Falls back to selecting the text when the clipboard is blocked. */
export function CopyCommand({
  command,
  label,
  align = "center",
  phoneMessage = copyMessages.copiedPhone,
}: {
  command: string;
  label?: string;
  align?: "center" | "start" | "stretch";
  phoneMessage?: string;
}) {
  const [state, setState] = useState<State>("idle");
  const [phone, setPhone] = useState(false);
  const code = useRef<HTMLElement>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const statusId = useId();

  useEffect(() => {
    const query = matchMedia(PHONE_QUERY);
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
      await navigator.clipboard.writeText(command);
      setState("copied");
    } catch {
      // some in-app browsers block the clipboard: select the text so it can be copied by hand
      if (details.current) details.current.open = true;
      const selection = getSelection();
      if (selection && code.current) selection.selectAllChildren(code.current);
      setState("fallback");
    }
  }

  const message =
    state === "copied"
      ? phone
        ? phoneMessage
        : copyMessages.copiedDesktop
      : state === "fallback"
        ? phone
          ? copyMessages.fallback
          : copyMessages.fallbackDesktop
        : "";

  return (
    <div className={styles.wrap} data-align={align} data-hero-block>
      <div className={styles.command}>
        {label ? (
          <span className={styles.label}>{label}</span>
        ) : (
          /* focusable so a keyboard can scroll a command longer than its box */
          <code ref={code} className={styles.code} tabIndex={0}>
            {command}
          </code>
        )}
        <button type="button" className={styles.button} onClick={copy} aria-describedby={statusId}>
          {state === "copied" && !phone
            ? copyMessages.copiedDesktop
            : label
              ? "Copy prompt"
              : copyMessages.idle}
        </button>
      </div>
      {label && (
        <details className={styles.prompt} ref={details}>
          <summary>Read full prompt</summary>
          <code ref={code}>{command}</code>
        </details>
      )}
      <p id={statusId} className={styles.status} role="status" aria-live="polite">
        {phone || state === "fallback" ? message : ""}
      </p>
    </div>
  );
}
