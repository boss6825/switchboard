// Every piece of copy on the marketing pages. Edit words here, not in components.

export const REPO_URL = "https://github.com/boss6825/switchboard";
export const INSTALL_COMMAND = "npx -y switchboard-pro install";

export const site = {
  name: "Switchboard",
  title: "Switchboard — connect your coding agents",
  description:
    "Your coding agents, working as one team. Switchboard lets Claude Code, Codex, Cursor, OpenCode and Antigravity pick up each other's work when one hits its limit.",
};

export type NavLink = { label: string; href: string; external?: boolean };

export const navLinks: NavLink[] = [
  { label: "Install", href: "/#start" },
  { label: "What is it", href: "/#what" },
  { label: "GitHub", href: REPO_URL, external: true },
];

export const hero = {
  // rendered as: Connect your agents so <br> they <em>never</em> hit a limit.
  headline: { before: "Connect your agents so", middle: "they", emphasis: "never", after: "hit a limit." },
  subtitle: "Your coding agents, working as one team, running on your computer.",
  signIn: "Sign in with Google",
  whatIs: "What is Switchboard?",
  meta: "Free and open source · macOS and Linux",
  mascotAlt: "Switchboard mascot, a walking light switch giving a thumbs up",
};

export const copyMessages = {
  idle: "Copy",
  copiedDesktop: "Copied",
  copiedPhone: "Copied — paste it in your computer's terminal",
  fallback: "Press and hold to copy",
  fallbackDesktop: "Press Ctrl+C",
};

export const about = {
  eyebrow: "What is Switchboard?",
  link: { label: "View on GitHub", href: REPO_URL },
  // rendered with "your" in the serif italic
  statement: {
    before:
      "Most coding agents work alone and forget what the others did. Switchboard connects the agents on",
    emphasis: "your",
    after: "computer so the work keeps going.",
  },
  columns: [
    {
      title: "Pick up where you stopped",
      body: "Hit a usage limit halfway through a task? Open another agent and say “continue my last Codex chat”. It reads that session, checks the repo as it is now, and carries on.",
    },
    {
      title: "Run agents like a team",
      body: "Your main agent plans, decides and reviews. It hands small tickets to the others, which work in the background, and checks their work before anything ships.",
    },
    {
      title: "It is yours",
      body: "Free and open source (AGPL-3.0), one small command-line tool on your own machine. It works with Claude Code, Codex, Cursor, OpenCode and Antigravity.",
    },
  ],
};

export const footer = {
  tagline: "Your coding agents, working as one team.",
  columns: [
    {
      heading: "Product",
      links: [
        { label: "What is it", href: "/#what" },
        { label: "Install", href: "/#start" },
        { label: "How to use", href: `${REPO_URL}#use`, external: true },
      ],
    },
    {
      heading: "Project",
      links: [
        { label: "GitHub", href: REPO_URL, external: true },
        { label: "Report an issue", href: `${REPO_URL}/issues`, external: true },
        { label: "License", href: `${REPO_URL}#license`, external: true },
      ],
    },
    {
      heading: "Works with",
      links: [
        { label: "Claude Code", href: "https://claude.com/claude-code", external: true },
        { label: "Codex", href: "https://developers.openai.com/codex/cli", external: true },
        { label: "Cursor", href: "https://cursor.com/docs/cli", external: true },
        { label: "OpenCode", href: "https://opencode.ai", external: true },
        { label: "Antigravity", href: "https://antigravity.google/product/antigravity-cli", external: true },
      ],
    },
  ] satisfies { heading: string; links: NavLink[] }[],
  bottom: ["Free and open source under AGPL-3.0.", "Product names and logos belong to their owners."],
};
