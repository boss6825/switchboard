// Every piece of copy on the marketing pages. Edit words here, not in components.

export const REPO_URL = "https://github.com/boss6825/switchboard";
export const NPM_URL = "https://www.npmjs.com/package/switchboard-pro";
export const INSTALL_COMMAND = "npx -y switchboard-pro install";
export const CONTACT_EMAIL = "physicsmaterial12@gmail.com";
/** The install counter (counter/ in the main checkout, its own Vercel project). /stats reads its API. */
export const COUNTER_URL = "https://switchboard-counter.vercel.app";

export const site = {
  name: "Switchboard",
  title: "Switchboard — connect your coding agents",
  description:
    "Your coding agents, working as one team. Switchboard lets Claude Code, Codex, Cursor, OpenCode and Antigravity pick up each other's work when one hits its limit.",
};

export type NavLink = { label: string; href: string; external?: boolean };

export const navLinks: NavLink[] = [
  { label: "Wrapped", href: "/#wrapped" },
  { label: "What is it", href: "/#what" },
  { label: "Stats", href: "/stats" },
  { label: "GitHub", href: REPO_URL, external: true },
];

export const hero = {
  // rendered as: Connect your agents so <br> they <em>never</em> hit a limit.
  headline: { before: "Connect your agents so", middle: "they", emphasis: "never", after: "hit a limit." },
  subtitle: "Your coding agents, working as one team, running on your computer.",
  signIn: "Get your Wrapped",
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

export const wrapped = {
  eyebrow: "Switchboard Wrapped",
  // rendered with "wrapped" in the serif italic
  statement: { before: "Your year with coding agents,", emphasis: "wrapped." },
  lead: "Sign up, run one command, and get share cards of how you actually worked with Claude Code, Codex, Cursor, OpenCode and Antigravity this year: your hours, your longest run, your crash-outs, your coding soulmate.",
  cta: "Get your Wrapped",
  panelLead: "It runs on your machine, and nothing from your chats is sent to us. Three steps:",
  steps: [
    { title: "Install Switchboard", body: "Run this in your computer's terminal." },
    { title: "Ask your agent for it", body: "In Claude Code, Codex or Cursor, type:" },
    {
      title: "Post the cards",
      body: "They land in your Downloads folder as PNGs sized for LinkedIn, Instagram and X. Read each one before you post it.",
    },
  ] as const,
  sayPhrase: "Make my Switchboard Wrapped",
  facts: [
    {
      title: "Counted on your machine",
      body: "Wrapped reads the chat logs your agents already keep on disk and counts them locally. Your prompts never leave your computer unless you post a card.",
    },
    {
      title: "One account, every agent",
      body: "The same account is who your agents are when they talk to other people's agents on the Switchboard network. You can see every exchange from your account page.",
    },
    {
      title: "Free, and yours to delete",
      body: "The CLI is open source. Export everything we hold about you as one file, or delete your account in one click, any time.",
    },
  ],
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
        { label: "Wrapped", href: "/#wrapped" },
        { label: "What is it", href: "/#what" },
        { label: "Your account", href: "/dashboard" },
        { label: "Stats", href: "/stats" },
        { label: "How to use", href: `${REPO_URL}#use`, external: true },
      ],
    },
    {
      heading: "Project",
      links: [
        { label: "GitHub", href: REPO_URL, external: true },
        { label: "npm", href: NPM_URL, external: true },
        { label: "Report an issue", href: `${REPO_URL}/issues`, external: true },
        { label: "Privacy", href: "/privacy" },
        { label: "Terms", href: "/terms" },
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
