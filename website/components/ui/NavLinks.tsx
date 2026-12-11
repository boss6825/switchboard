"use client";

import Link from "next/link";
import { navLinks, type NavLink } from "@/content/site";
import { useSession } from "@/lib/auth/useSession";
import { MobileMenu } from "./MobileMenu";
import styles from "./Nav.module.css";

/** The nav links; signed-in visitors also get a link to their dashboard. */
export function NavLinks() {
  const session = useSession();
  const links: NavLink[] =
    session.status === "signed-in"
      ? [...navLinks.slice(0, 2), { label: "Dashboard", href: "/dashboard" }, ...navLinks.slice(2)]
      : navLinks;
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
      <MobileMenu
        links={session.status === "signed-in" ? links : [...links, { label: "Sign in", href: "/sign-in" }]}
      />
    </>
  );
}
