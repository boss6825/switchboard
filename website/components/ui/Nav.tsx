import { Brand } from "./Brand";
import { NavLinks } from "./NavLinks";
import styles from "./Nav.module.css";

export function Nav() {
  return (
    <nav className={styles.nav} aria-label="Main">
      <Brand className={styles.brand} />
      <NavLinks />
    </nav>
  );
}
