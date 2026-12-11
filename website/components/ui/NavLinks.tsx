"use client";

import Link from "next/link";
import { navLinks, type NavLink } from "@/content/site";
import { useSession } from "@/lib/auth/useSession";
import { MobileMenu } from "./MobileMenu";
import styles from "./Nav.module.css";

/** The nav links, then "Dashboard" for signed-in visitors or "Sign in" for everyone else. */
export function NavLinks() {
  const session = useSession();
  const account: NavLink =
    session.status === "signed-in"
      ? { label: "Dashboard", href: "/dashboard" }
      : { label: "Sign in", href: "/sign-in" };
  const links: NavLink[] = [...navLinks, account];
  return (
    <>
      <div className={styles.links}>
        {links.map((link) =>
          link.external ? (
            <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer">
              {link.label} ↗
            </a>
          ) : (
            <Link key={link.label} href={link.href} prefetch={false}>
              {link.label}
            </Link>
          ),
        )}
      </div>
      <MobileMenu links={links} />
    </>
  );
}
