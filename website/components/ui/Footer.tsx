import Link from "next/link";
import { footer } from "@/content/site";
import { Brand } from "./Brand";
import styles from "./Footer.module.css";

export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.about}>
          <Brand className={styles.brand} />
          <p>{footer.tagline}</p>
        </div>
        {footer.columns.map((column) => (
          <nav key={column.heading} aria-label={column.heading}>
            <h2 className={styles.heading}>{column.heading}</h2>
            <ul>
              {column.links.map((link) => (
                <li key={link.label}>
                  {link.external ? (
                    <a href={link.href} target="_blank" rel="noopener noreferrer">
                      {link.label}
                    </a>
                  ) : (
                    <Link href={link.href}>{link.label}</Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className={styles.bottom}>
        {footer.bottom.map((line) => (
          <span key={line}>{line}</span>
        ))}
        <span>
          Made by {footer.madeBy.name} ·{" "}
          {footer.madeBy.links.map((link, i) => (
            <span key={link.label}>
              {i > 0 && " · "}
              <a href={link.href} target="_blank" rel="noopener noreferrer">
                {link.label}
              </a>
            </span>
          ))}
        </span>
      </div>
    </footer>
  );
}
