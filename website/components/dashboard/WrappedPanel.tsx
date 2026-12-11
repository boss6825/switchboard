import { CopyCommand } from "@/components/ui/CopyCommand";
import { INSTALL_COMMAND, wrapped } from "@/content/site";
import { Panel } from "./Panel";
import styles from "./Dashboard.module.css";

/** The three steps to a Wrapped, with the install command to copy. */
export function WrappedPanel({ welcome }: { welcome: boolean }) {
  return (
    <Panel title={welcome ? "You're in. Get your Wrapped" : "Get your Wrapped"} id="wrapped-title">
      <p className={styles.lead}>{wrapped.panelLead}</p>
      <ol className={styles.steps}>
        <li>
          <strong>{wrapped.steps[0].title}</strong>
          <div className={styles.install}>
            <CopyCommand align="start" command={INSTALL_COMMAND} />
          </div>
        </li>
        <li>
          <strong>{wrapped.steps[1].title}</strong>
          <p>{wrapped.steps[1].body}</p>
          <p className={styles.say}>{wrapped.sayPhrase}</p>
        </li>
        <li>
          <strong>{wrapped.steps[2].title}</strong>
          <p>{wrapped.steps[2].body}</p>
        </li>
      </ol>
      <details className={styles.details}>
        <summary>Run it by hand instead</summary>
        <p>Counts your chats and writes a brief:</p>
        <code className={styles.code}>sw wrapped</code>
        <p>Your agent reads the brief and writes the jokes, then:</p>
        <code className={styles.code}>sw wrapped render --handle @you</code>
      </details>
    </Panel>
  );
}
