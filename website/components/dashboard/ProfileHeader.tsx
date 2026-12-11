import Image from "next/image";
import type { User } from "@/lib/api";
import { SignOutButton } from "./SignOutButton";
import styles from "./Dashboard.module.css";

export function ProfileHeader({ user }: { user: User }) {
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <header className={styles.profile}>
      {user.avatarUrl ? (
        <Image className={styles.avatar} src={user.avatarUrl} alt="" width={48} height={48} unoptimized />
      ) : (
        <span className={styles.avatar} aria-hidden="true">
          {initials}
        </span>
      )}
      <div className={styles.who}>
        <h1 className={styles.name}>{user.name}</h1>
        <p className={styles.email}>{user.email}</p>
      </div>
      <SignOutButton />
    </header>
  );
}
