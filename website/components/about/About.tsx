import { about } from "@/content/site";
import styles from "./About.module.css";

export function About() {
  const { before, emphasis, after } = about.statement;
  return (
    <section className={styles.about} id="what" aria-labelledby="what-heading">
      <div className={styles.inner}>
        <div className={styles.head}>
          <p className={styles.eyebrow} id="what-heading">
            {about.eyebrow}
          </p>
          <a className={styles.link} href={about.link.href} target="_blank" rel="noopener noreferrer">
            {about.link.label} ↗
          </a>
        </div>
        <h2 className={styles.statement}>
          {before} <em>{emphasis}</em> {after}
        </h2>
        <ol className={styles.columns}>
          {about.columns.map((column, i) => (
            <li className={styles.column} key={column.title}>
              <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <h3>{column.title}</h3>
              <p>{column.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
