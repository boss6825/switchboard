import { WrappedPrompt } from "@/components/wrapped/WrappedPrompt";
import { wrapped } from "@/content/site";
import { Panel } from "./Panel";
import styles from "./Dashboard.module.css";

/** The three steps to a Wrapped, with the full prompt to copy. */
export function WrappedPanel({ welcome }: { welcome: boolean }) {
  return (
    <Panel title={welcome ? "You're in. Get your Wrapped" : "Get your Wrapped"} id="wrapped-title">
      <p className={styles.lead}>{wrapped.panelLead}</p>
      <ol className={styles.steps}>
        <li>
          <strong>{wrapped.steps[0].title}</strong>
          <div className={styles.install}>
            <WrappedPrompt align="start" />
          </div>
        </li>
        <li>
          <strong>{wrapped.steps[1].title}</strong>
          <p>{wrapped.steps[1].body}</p>
        </li>
        <li>
          <strong>{wrapped.steps[2].title}</strong>
          <p>{wrapped.steps[2].body}</p>
        </li>
      </ol>
      <details className={styles.details}>
        <summary>Run it by hand instead</summary>
        <code className={styles.code}>npx -y switchboard-pro@latest install</code>
        <p>Counts your chats and writes a brief:</p>
        <code className={styles.code}>npx -y switchboard-pro@latest wrapped</code>
        <p>Your agent reads the brief and writes the jokes, then:</p>
        <code className={styles.code}>npx -y switchboard-pro@latest wrapped render --json</code>
      </details>
    </Panel>
  );
}
