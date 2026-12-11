import { ButtonLink } from "@/components/ui/Button";
import type { Account } from "@/lib/api";
import { isoDate, providerName } from "./format";
import { SignOutButton } from "./SignOutButton";
import styles from "./Dashboard.module.css";

export function ProfileHeader({
  account,
  link,
}: {
  account: Account;
  link: { href: string; label: string };
}) {
  const shown = account.name || `@${account.handle}`;
  const initials = (account.name || account.handle)
    .split(/[\s_]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  const methods = account.sign_in.map((s) => providerName(s.provider));
  return (
    <header className={styles.profile}>
      <span className={styles.avatar} aria-hidden="true">
        {initials}
      </span>
      <div className={styles.who}>
        <h1 className={styles.name}>{shown}</h1>
        <p className={styles.email}>
          {account.name && <span>@{account.handle} · </span>}
          {account.email ?? "No email"}
        </p>
        <p className={styles.meta}>
          {methods.length ? `Signs in with ${[...new Set(methods)].join(", ")}` : "No sign-in methods"}
          {account.since && ` · Member since ${isoDate(account.since)}`}
        </p>
      </div>
      <div className={styles.headActions}>
        <ButtonLink href={link.href} variant="ghost" prefetch={false}>
          {link.label}
        </ButtonLink>
        <SignOutButton />
      </div>
    </header>
  );
}
