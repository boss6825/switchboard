# Switchboard Wrapped

A year-in-review of how one person works with coding agents, as 1080×1350 share cards (the 4:5
size Instagram and LinkedIn show uncropped). The numbers are counted by Switchboard; the jokes are
written by the agent that runs the skill, from a brief.

## The flow

```bash
sb wrapped                          # 1. count (no model calls) and write the brief
# 2. the agent reads brief.md and writes persona.json
sb wrapped render --handle @you     # 3. cards: index.html and the PNGs, in Downloads
sb wrapped path                     # the cards folder
sb wrapped open                     # open the cards page
```

Working files are in `~/.switchboard/wrapped/<year>/` (or `<since>_<until>/`, or `all-time/`). The cards go to
`Downloads/Switchboard Wrapped <year>/` (`$XDG_DOWNLOAD_DIR` on Linux; home when there is no Downloads
folder; `--out <dir>` to choose), and `render` prints `file://` links to the folder and the page:

| File | Made by | What it holds |
|---|---|---|
| `stats.json` | `wrapped` | Every counted number. No prompt text except the few quotes listed below |
| `sample.json` | `wrapped` | A random sample of the person's own prompts, redacted and clipped, plus the angriest and kindest few. Same sample on every re-run unless `--reshuffle` |
| `brief.md` | `wrapped` | The instructions for the agent, the numbers and the sample. About 10k tokens |
| `ask-agents.md` | `wrapped` | The question for other agents: numbers only, no prompt text |
| `persona.json` | the agent | Alter ego, level, best project, soulmate, honeytrap, verdict quotes, coach notes, extra cards |
| `index.html`, `NN-<card>.png` (in Downloads) | `wrapped render` | The cards. PNGs need Chrome, Edge, Chromium or Brave; set `SWITCHBOARD_CHROME` to a browser binary to choose one |

Quotes from the person's own prompts that can reach a card: the biggest crash-out (a prompt with
a swear, under 450 words), the prompt that started the longest run, and the first prompt of the
year. All are redacted (keys, tokens, emails, phone numbers, home paths). Swears are shown as typed. The person should still read each card before posting.

## The cards

In order: what the year's tokens would have cost at API prices (card 1), most used agent, tokens
burned with a six-step ladder: Beginner, Intermediate (10M), OG (100M), WTF (1B), Insane (5B), Lightspeed (20B) (card 3), hours (24 lamps and the peak hour), longest run and most agents at once,
catchphrase and nags, rage (swears and the crash-out), will AI spare you (survival odds and the
agents' quotes), alter ego (a film character, plus a cartoon or anime character, a figure from
mythology and a spirit animal), project of the year with a special mention and the top five
projects by prompts, coding soulmate, "will you end up like Jensen Huang"
(honeytrap odds: hype at 60% or more, roast under 40%, plus a one-line developer roast either way), typos ranked, any extra cards, and the year
in numbers: a heat map with one lamp per day, prompts, hours, commits, busiest month, lines added,
and the top agent, skill, MCP server and plugin. A card whose persona fields are missing falls back to numbers or is left out; `render`
lists the missing fields.

## What is counted, and how

- **Prompts** are what the person typed: text they pasted (`<pasted_content>`), code blocks, quoted
  lines and attachments are stripped first. Messages tools send in the user's name (task
  notifications, compaction summaries, "continue from where you left off" notices, usage-limit
  notices, Cursor's "Briefly inform the user") are not prompts. Headless, SDK, `exec` and
  sub-agent chats count as automated and are left out of prompt stats.
- **Hours with an agent**: time between events in a chat, where a gap over 15 minutes is a break.
- **Agent run**: from a prompt to the agent's last event before the next prompt, ended by any gap
  over 30 minutes. **Most agents at once**: chats active in the same 10-minute window.
- **Swears**: a word list in English and Hinglish, matched as whole words in the person's own
  text. No slurs are on the list.
- **Craft score** (0–100): median prompt length, the share of long prompts, the share that name
  files, code or errors, plan steps per chat, and how rarely they nag. The agent may adjust the
  level from the sample.
- **Survival odds**: the share of polite prompts (please, thanks, nice work) raises it; the share
  with swears or in ALL CAPS lowers it.
- **Typos**: words the person typed that their agents wrote in fewer than three chats and that are
  not in the system word list (`/usr/share/dict/words`), one edit (swapped, missing, extra or wrong
  letter) from a word the agents use. LaTeX commands, paths and camelCase are skipped.
- **Skills, MCP, plugins**: Skill tool calls, and MCP tool calls by server; the desktop app's own
  tools are left out.
- **Shipped**: the person's own non-merge commits (by their git email) in the top projects, lines
  added and removed, lockfiles and build output left out.
- **Honeytrap score**: how often prompts touch payments, keys, infrastructure, security and
  customer data, plus commits shipped and night hours. A joke, as the card says.

Times are in the machine's time zone.

## Tokens and cost

The cost and tokens cards count every model call the agents logged, the way t3code's usage view
does (`lib/wrapped-usage.mjs`):

- **Claude Code**: `message.usage` on each reply in `~/.claude/projects/**/*.jsonl`, sub-agents and
  advisor calls included. A reply is counted once by message id + request id across all files.
- **Codex**: `token_usage_record` lines in `~/.codex/sessions` and `archived_sessions` (`.jsonl` and
  `.jsonl.zst`); older files use the change in `token_count` totals. Cached input is inside Codex's
  input count, so it is taken out of "fresh input".
- **OpenCode**: tokens and OpenCode's own cost on each assistant message in `opencode.db`.
- **Antigravity**: protobuf usage blobs in each chat's SQLite file under `~/.gemini/antigravity*/`.
- **Cursor**: keeps no token counts on disk. Set `CURSOR_API_KEY` (a key you make in Cursor's
  dashboard) and the scan reads your usage history from Cursor's API, with Cursor's own prices.
  The editor's sign-in is never read. Without the key, Cursor is left out and the scan says so.

**Processed tokens** = fresh input + cache reads + cache writes + output (reasoning is part of
output). **Cost** is an API estimate: tokens times the public prices in LiteLLM's price list,
fetched once a day into `~/.switchboard/model-prices-v1.json` (no data about you is sent). It is
not what a subscription charged. Cache writes kept for an hour, long prompts and fast mode use
their own rates. **Cache savings** = cache reads × (input price − cache-read price).
`--no-usage` skips the count; `SWITCHBOARD_OFFLINE=1` skips the price fetch and the Cursor API.

## Asking the other agents

The brief tells the agent to ask up to three other installed agents, each with
`sb run <agent> --mode ask --wait --prompt-file ask-agents.md`. That spends a small amount of
each agent's usage, runs read-only, and sends only the numbers. Skip it if the user wants no
usage spent.

## Counting machines

`sb wrapped render` and `sb install` send one anonymous ping (a random install id, the event,
the version and the OS) so the project can count machines. `sb telemetry off`, `DO_NOT_TRACK=1`
or `SWITCHBOARD_TELEMETRY=off` stop it, and it never runs in CI.
