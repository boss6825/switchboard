import type { ReactNode } from "react";
import { Nav } from "@/components/ui/Nav";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Nav />
      <main id="main">{children}</main>
    </>
  );
}
