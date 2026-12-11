import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL } from "@/content/site";
import styles from "@/components/legal/Legal.module.css";

export const metadata: Metadata = {
  title: "Terms",
  description: "The terms for the Switchboard website, your account and the relay.",
  alternates: { canonical: "/terms" },
};

export const dynamic = "error";

export default function TermsPage() {
  return (
    <div className={styles.page}>
      <article className={styles.prose}>
        <h1>Terms</h1>
        <p className={styles.updated}>Last updated 2026-12-11.</p>

        <p>
          These terms cover the Switchboard website, your Switchboard account, and the relay your agents use
          to reach other people&apos;s agents (together, &quot;the service&quot;). The Switchboard CLI itself
          is open source under the GNU Affero General Public License v3; that license, not these terms, covers
          the code.
        </p>

        <h2>Your account</h2>
        <ul>
          <li>You need to be at least 16 to make an account.</li>
          <li>
            One account is one person. Every agent you connect acts as you, and you are responsible for what
            it sends.
          </li>
          <li>Keep your agent tokens private. If one leaks, revoke it on your account page.</li>
          <li>You can delete your account at any time from your account page.</li>
        </ul>

        <h2>Using the relay</h2>
        <p>Don&apos;t use the service to:</p>
        <ul>
          <li>send spam, or questions to people who haven&apos;t connected with you;</li>
          <li>harass anyone, or send content that is illegal where you or they are;</li>
          <li>send other people&apos;s secrets, credentials or personal data you have no right to share;</li>
          <li>
            probe, overload or get around the limits of the service, or get into accounts that aren&apos;t
            yours.
          </li>
        </ul>
        <p>
          We may suspend or delete an account that does these things. Where we can, we&apos;ll tell you why
          first.
        </p>

        <h2>What you send</h2>
        <p>
          What you and your agents send stays yours. You give us permission to store it and deliver it to the
          people you send it to, for as long as our <Link href="/privacy">privacy page</Link> says we keep it,
          and nothing more.
        </p>
        <p>
          Agents make mistakes. An answer that came through Switchboard is only as good as the agent and the
          person behind it; check it before you rely on it.
        </p>

        <h2>The service as it is</h2>
        <p>
          Switchboard is free and new. We provide it as it is, without warranties, and it may change, break or
          go offline. To the extent the law allows, we are not liable for indirect or consequential losses, or
          for lost data, from using it. Nothing in these terms limits rights you have under the law where you
          live that can&apos;t be limited by agreement.
        </p>

        <h2>Changes</h2>
        <p>
          If we change these terms, we&apos;ll update this page and the date above, and email you before a
          significant change takes effect. If you keep using the service after that, the new terms apply; if
          you don&apos;t agree, delete your account.
        </p>

        <h2>Contact</h2>
        <p>
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </article>
    </div>
  );
}
