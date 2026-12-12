import { WrappedPrompt } from "@/components/wrapped/WrappedPrompt";
import Link from "next/link";
import { INSTALL_COMMAND, REPO_URL } from "@/content/site";
import { last30Days, osSplit, topSources, type Stats } from "@/lib/stats/counter";
import styles from "./Stats.module.css";

const fmt = (n: number) => n.toLocaleString("en-US");

/** The install counter: machines, Wrapped runs, npm downloads, the last 30 days and where people come from. */
export function StatsBoard({ stats }: { stats: Stats | null }) {
  return (
    <div className={styles.page}>
      <p className={styles.eyebrow}>Switchboard stats</p>
      <h1 className={styles.title}>Installed on this many computers</h1>
      {stats ? <Board stats={stats} /> : <Unavailable />}
      <div className={styles.note}>
        <p>
          How this is counted: when you install Switchboard or make a Wrapped, the CLI sends one request with
          a random ID made on your machine, the event name, the Switchboard version and your OS. Nothing about
          you or your chats, and it is not linked to your account. Your IP address is not stored.
        </p>
        <p>
          Turn it off with <code>sw telemetry off</code>, or set <code>DO_NOT_TRACK=1</code>. Get Switchboard:{" "}
          <code>{INSTALL_COMMAND}</code>. Source on{" "}
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
          . More in our <Link href="/privacy">privacy page</Link>.
        </p>
      </div>
    </div>
  );
}

function Unavailable() {
  return (
    <p className={styles.unavailable} role="status">
      The count isn&apos;t available right now. It refreshes every minute; try again shortly.
    </p>
  );
}

function Board({ stats }: { stats: Stats }) {
  // the 30 days end on the day the counter answered, which is when these numbers are from
  const now = Date.parse(stats.at) || 0;
  const digits = String(stats.machines).padStart(4, "0").split("");
  const days = last30Days(stats.newMachinesByDay, now);
  const max = Math.max(1, ...days.map((d) => d.n));
  const sum = days.reduce((total, d) => total + d.n, 0);
  const os = osSplit(stats.os);
  const sources = topSources(stats.sources);
  return (
    <>
      <div
        className={styles.meter}
        role="img"
        aria-label={`${fmt(stats.machines)} ${stats.machines === 1 ? "machine" : "machines"}`}
      >
        {digits.map((digit, i) => (
          <span key={i} className={styles.wheel} aria-hidden="true">
            {digit}
          </span>
        ))}
      </div>
      <p className={styles.label}>
        <b>{fmt(stats.machines)}</b> {stats.machines === 1 ? "machine has" : "machines have"} installed
        Switchboard and kept the count on.
      </p>

      <section className={styles.cells} aria-label="Other counts">
        <div>
          <p className={styles.n}>{fmt(stats.wrapped.machines)}</p>
          <p>machines made a Switchboard Wrapped</p>
        </div>
        <div>
          <p className={styles.n}>{fmt(stats.wrapped.runs)}</p>
          <p>Wrapped runs in all</p>
        </div>
        <div>
          <p className={styles.n}>
            {stats.npmDownloadsLastYear == null ? "n/a" : fmt(stats.npmDownloadsLastYear)}
          </p>
          <p>npm downloads in the last year</p>
        </div>
        <div>
          <p className={styles.n}>{os ? `${os.share}%` : "–"}</p>
          <p>{os ? `on ${os.top}${os.next ? `, then ${os.next}` : ""}` : "by operating system"}</p>
        </div>
      </section>
      <div style={{ marginTop: 20 }}>
        <WrappedPrompt align="center" />
      </div>

      <section className={styles.section}>
        <h2>New machines, last 30 days</h2>
        <div
          className={styles.lamps}
          role="img"
          aria-label={`${fmt(sum)} new machines in the last 30 days, ${fmt(days[29]?.n ?? 0)} today`}
        >
          {days.map(({ day, n }, i) => (
            <span
              key={day}
              className={styles.lamp}
              data-lit={n > 0}
              data-today={i === 29}
              style={{ opacity: n ? Math.max(0.3, Math.sqrt(n / max)) : undefined }}
              title={`${day}: ${n} new`}
            />
          ))}
        </div>
        <div className={styles.axis}>
          <span>{days[0]?.day}</span>
          <span>today (UTC)</span>
        </div>
      </section>

      <section className={styles.section}>
        <h2>Where people come from</h2>
        {sources.length ? (
          <ol className={styles.sources}>
            {sources.map((s) => (
              <li key={`${s.how}:${s.name}`}>
                <span>
                  <b>{s.name}</b> <small>({s.how})</small>
                </span>
                <span>{fmt(s.n)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.small}>No visits counted yet.</p>
        )}
      </section>

      <p className={styles.small}>
        {stats.persistent
          ? `Updated ${stats.at.slice(0, 16).replace("T", " ")} UTC. Refreshes every minute.`
          : "The counter is running without a database: these numbers reset when it restarts."}
      </p>
    </>
  );
}
