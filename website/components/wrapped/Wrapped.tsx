import { INSTALL_COMMAND, wrapped } from "@/content/site";
import about from "@/components/about/About.module.css";
import { WrappedCta } from "./WrappedCta";
import styles from "./Wrapped.module.css";

/** The Wrapped section of the landing page: what it is, the three steps, and what happens to your data. */
export function Wrapped() {
  const { before, emphasis } = wrapped.statement;
  return (
    <section className={about.about} id="wrapped" aria-labelledby="wrapped-heading">
      <div className={`${about.inner} ${styles.inner}`}>
        <div className={about.head}>
          <p className={about.eyebrow} id="wrapped-heading">
            {wrapped.eyebrow}
          </p>
        </div>
        <h2 className={about.statement}>
          {before} <em>{emphasis}</em>
        </h2>
        <p className={styles.lead}>{wrapped.lead}</p>
        <WrappedCta />
        <ol className={about.columns}>
          {wrapped.steps.map((step, i) => (
            <li className={about.column} key={step.title}>
              <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
              {i === 0 && <code className={styles.code}>{INSTALL_COMMAND}</code>}
              {i === 1 && <code className={styles.code}>{wrapped.sayPhrase}</code>}
            </li>
          ))}
        </ol>
        <ul className={styles.facts}>
          {wrapped.facts.map((fact) => (
            <li key={fact.title}>
              <h3>{fact.title}</h3>
              <p>{fact.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
