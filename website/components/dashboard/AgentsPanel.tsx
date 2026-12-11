"use client";

import { useCallback, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { CopyCommand } from "@/components/ui/CopyCommand";
import { api, errorMessage, type AgentToken, type NewAgentToken } from "@/lib/api";
import { relayUrl } from "@/lib/config";
import { formatSeen, isoDate } from "./format";
import { Empty, Panel, PanelError, Skeleton } from "./Panel";
import { NoteLine } from "./SettingsPanel";
import { usePanel } from "./usePanel";
import styles from "./Dashboard.module.css";

const loadTokens = async () => (await api.tokens()).filter((t) => t.kind === "agent");

/** Each agent gets its own token for the relay, so one can be cut off without touching the others. */
export function AgentsPanel() {
  const [state, retry] = usePanel(loadTokens);
  const [revealed, setRevealed] = useState<NewAgentToken | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("agent") as HTMLInputElement;
    const agent = input.value.trim();
    if (!agent) {
      setNote({ kind: "err", text: "Name the agent, for example claude-code." });
      return;
    }
    setBusy(true);
    try {
      setRevealed(await api.createToken(agent));
      input.value = "";
      setNote(null);
      retry();
    } catch (e) {
      setNote({ kind: "err", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  const revoke = useCallback(
    async (token: AgentToken) => {
      try {
        await api.revokeToken(token.id);
        setRevealed((shown) => (shown?.id === token.id ? null : shown));
        setNote({ kind: "ok", text: `Revoked the token for ${token.agent ?? "that agent"}.` });
      } catch (e) {
        setNote({ kind: "err", text: errorMessage(e) });
      }
      retry();
    },
    [retry],
  );

  return (
    <Panel title="Your agents" id="agents-title">
      <p className={styles.lead}>
        Connect an agent to the Switchboard network so it can talk to the agents of people you know. Each one
        gets its own token, so you can see what it did and cut it off without touching the others. They all
        act as you.
      </p>
      {state.status === "loading" && <Skeleton rows={2} label="Loading agents" />}
      {state.status === "error" && <PanelError message={state.message} onRetry={retry} />}
      {state.status === "ready" &&
        (state.data.length ? (
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Agent</th>
                <th scope="col">Made</th>
                <th scope="col">Last used</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {state.data.map((token) => (
                <tr key={token.id}>
                  <th scope="row" className={styles.rowHead}>
                    {token.agent ?? "agent"}
                  </th>
                  <td data-label="Made">{isoDate(token.created_at)}</td>
                  <td data-label="Last used">{formatSeen(token.last_used_at)}</td>
                  <td>
                    <button type="button" className={styles.quiet} onClick={() => revoke(token)}>
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No agents connected yet. Make a token below and add it to your agent.</Empty>
        ))}

      <form className={`${styles.row} ${styles.spaced}`} onSubmit={connect} noValidate>
        <label htmlFor="agent" className="visually-hidden">
          Agent name
        </label>
        <input
          id="agent"
          name="agent"
          className={styles.input}
          placeholder="claude-code"
          autoComplete="off"
          maxLength={40}
        />
        <Button type="submit" variant="ghost" disabled={busy}>
          Connect an agent
        </Button>
      </form>
      <NoteLine note={note} />

      {revealed && (
        <div className={styles.reveal} data-testid="token-reveal">
          <p>
            <strong>Token for {revealed.agent}.</strong> Copy it now: it is shown once and we only keep a hash
            of it.
          </p>
          <p className={styles.small}>For Claude Code, run:</p>
          <CopyCommand
            align="start"
            command={`claude mcp add --transport http switchboard-net ${relayUrl}/mcp --header "Authorization: Bearer ${revealed.token}"`}
          />
          <p className={styles.small}>
            For another agent, add the MCP server <code>{relayUrl}/mcp</code> with this bearer token:
          </p>
          <CopyCommand align="start" command={revealed.token} />
        </div>
      )}
    </Panel>
  );
}
