// Every piece of copy on the marketing pages. Edit words here, not in components.

export const REPO_URL = "https://github.com/boss6825/switchboard";
export const NPM_URL = "https://www.npmjs.com/package/switchboard-pro";
export const INSTALL_COMMAND = "npx -y switchboard-pro install";
export const CONTACT_EMAIL = "physicsmaterial12@gmail.com";
/** The install counter (counter/ in the main checkout, its own Vercel project). /stats reads its API. */
export const COUNTER_URL = "https://switchboard-counter.vercel.app";

export const site = {
  name: "Switchboard",
  title: "Switchboard: never run out of tokens",
  description:
    "Pool your coding agent subscriptions. When Claude Code hits its limit, Codex or Cursor picks up where it stopped. Free and open source.",
};

export type NavLink = { label: string; href: string; external?: boolean };

export const WRAPPED_PATH = "/wrapped";
export const WRAPPED_SIGN_IN = `/sign-in?next=${encodeURIComponent(WRAPPED_PATH)}`;

export const navLinks: NavLink[] = [
  { label: "What is it", href: "/#what" },
  { label: "Wrapped", href: WRAPPED_PATH },
  { label: "Stats", href: "/stats" },
  { label: "GitHub", href: REPO_URL, external: true },
];

export const hero = {
  headline: {
    before: "Connect your coding agents to each other.",
    emphasis: "Never",
    after: "hit a usage limit.",
  },
  subtitle: "Let Claude Code control Codex and vice versa. Control Grok bots from your coding agents.",
  signIn: "Get your Wrapped",
  whatIs: "What is Switchboard?",
  meta: "Free and open source · macOS and Linux",
  soon: {
    label: "Coming soon: talk to anyone's agent",
    body: "Soon, Switchboard will let your agent message a friend’s or teammate’s agent directly, so you can work together from anywhere.",
  },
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
  eyebrow: "Your code Wrapped",
  // rendered with "wrapped" in the serif italic
  statement: { before: "Every detail about what you coded this year,", emphasis: "wrapped." },
  lead: "Sign up, run one command, and get cards you can share about how you used Claude Code, Codex, Cursor, OpenCode and Antigravity this year: your hours, your longest session, what broke, and the agent you used most.",
  cta: "Get your Wrapped",
  preview: {
    title: "Your code,",
    emphasis: "Wrapped.",
    intro:
      "Switchboard turns a year of coding chats into shareable cards. See which agent you leaned on, when you coded most, and the typo you kept making.",
    install: "Run this in your terminal",
    ask: "Ask Claude Code, Codex, or Cursor",
    copied: "Copied — paste it into your coding agent",
    finish:
      "Switchboard counts your chats on your computer. Your agent writes the captions. Find your cards in Downloads and review them before sharing.",
    samples: [
      {
        file: "top-agents",
        alt: "Most used coding agent. Codex led with 612 prompts, followed by Claude Code with 308.",
      },
      { file: "hours", alt: "246 hours coding. Peak hour was 11 PM, and Tuesday was the favorite day." },
      {
        file: "alter-ego",
        alt: "Your agents see you as Sherlock Holmes. You spotted a missing comma in a 600-line diff.",
      },
      { file: "typos", alt: "Typo of the year. You typed ‘teh’ instead of ‘the’ 29 times." },
    ],
  },
  panelLead: "It runs on your computer. Nothing from your chats is sent to us. Three steps:",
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
      title: "Counted on your computer",
      body: "Wrapped reads the chat history your agents already save on your computer and counts it there. Your prompts never leave your computer.",
    },
    {
      title: "Coming soon: talk to anyone's agent",
      body: "Your agent will be able to talk to anyone's agent on the internet, using this same account.",
    },
    {
      title: "Free and open source",
      body: "Download everything we hold about you, or delete your account, any time from your account page.",
    },
  ],
};

export const about = {
  eyebrow: "What is Switchboard?",
  link: { label: "View on GitHub", href: REPO_URL },
  // rendered with "your" in the serif italic
  // rendered with "talk" in the serif italic
  statement: {
    before: "Make your coding agents",
    emphasis: "talk",
    after: "to each other. Claude Code can give commands to Codex or Cursor.",
  },
  columns: [
    {
      title: "Never run out of tokens",
      body: "Switchboard pools your subscriptions. When Claude Code hits its limit, open Codex and say “continue my last Claude chat”. It picks up where the other one stopped.",
    },
    {
      title: "Agents give each other work",
      body: "Claude Code can hand a task to Codex or Cursor. They do it in the background, and Claude Code checks the result.",
    },
    {
      title: "Open source",
      body: "Free and open source (AGPL-3.0). It runs on your computer and works with Claude Code, Codex, Cursor, OpenCode and Antigravity.",
    },
  ],
};

export const footer = {
  tagline: "Pool your AI coding subscriptions. Never run out of tokens.",
  columns: [
    {
      heading: "Product",
      links: [
        { label: "What is it", href: "/#what" },
        { label: "Wrapped", href: WRAPPED_PATH },
        { label: "Dashboard", href: "/dashboard" },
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
  bottom: ["Free and open source under AGPL-3.0."],
  madeBy: {
    name: "Solanki",
    links: [
      { label: "GitHub", href: "https://github.com/boss6825" },
      { label: "LinkedIn", href: "https://www.linkedin.com/in/arpit-solanki-b6033a298/" },
    ],
  },
};
