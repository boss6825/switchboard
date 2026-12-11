// Everything the hero animation draws, as plain data. Edit here to move agents or reshape the cord.

/** Pulse loop, in milliseconds. One cycle = travel + work for each agent + outro + rest. */
export const TIMING = {
  travel: 3400, // total time the pulse spends moving, shared out by distance
  work: 480, // how long each agent works before it hits its limit
  outro: 600, // pulse is home; every limit still showing
  rest: 400, // everything reset, before the next cycle
} as const;

export const FLOAT_PX = 4; // idle drift of each jack
export const ASCII_CLEARANCE = 20; // px kept blank either side of the cord
export const ASCII_FRAME_MS = 80; // the ASCII redraws about 12 times a second
export const MAX_DPR = 2; // canvas resolution cap

export type AgentId = "claude" | "codex" | "grok" | "cursor" | "opencode" | "antigravity";

export type Agent = {
  id: AgentId;
  name: string;
  icon: string; // file in public/agents
  mono: boolean; // black logo, shown inverted to white
};

/** In the order the pulse visits them. */
export const AGENTS: readonly Agent[] = [
  { id: "claude", name: "Claude", icon: "/agents/claude-color.svg", mono: false },
  { id: "codex", name: "Codex", icon: "/agents/openai.svg", mono: true },
  { id: "grok", name: "Grok", icon: "/agents/grok.svg", mono: true },
  { id: "cursor", name: "Cursor", icon: "/agents/cursor.svg", mono: true },
  { id: "opencode", name: "OpenCode", icon: "/agents/opencode.svg", mono: true },
  { id: "antigravity", name: "Antigravity", icon: "/agents/antigravity-color.svg", mono: false },
];

/**
 * A point the cord passes through:
 *   AgentId                          an agent's jack
 *   { mascot: [x, y], dx?, dy? }     a spot on the mascot (fractions of the image), plus px
 *   { under: x }                     below the hero text, x px (at reference size) from the centre
 *   { side: -1 | 1, level }          the left or right edge, level with the plug, hand or band
 */
export type WirePoint =
  | AgentId
  | { mascot: readonly [number, number]; dx?: number; dy?: number }
  | { under: number }
  | { side: -1 | 1; level: "plug" | "hand" | "band" };

/**
 * Agent positions:
 *   "orbit": px from the hero centre on a reference-size hero, scaled to the real one
 *            (scale = clamp(min, min(W / refW, H / refH), max)). CSS uses the same formula,
 *            so the jacks are in place before any script runs.
 *   "band":  a zig-zag row below the hero text, spread across the width (phones).
 */
export type Layout =
  | {
      kind: "orbit";
      ref: readonly [number, number];
      scale: readonly [number, number];
      agents: Readonly<Record<AgentId, readonly [number, number]>>;
      wire: readonly WirePoint[];
    }
  | {
      kind: "band";
      rows: readonly [number, number]; // px below the text for even and odd agents
      inset: number; // px kept clear at each side
      wire: readonly WirePoint[];
    };

export const PLUG = [0.06, 0.68] as const; // where the cord leaves the mascot
export const HAND = [0.9, 0.24] as const; // where it comes back

export const LAYOUTS = {
  desktop: {
    kind: "orbit",
    ref: [1366, 696],
    scale: [0.62, 1.3],
    agents: {
      claude: [-400, -227],
      codex: [-505, -20],
      grok: [-420, 200],
      cursor: [420, 200],
      opencode: [505, -20],
      antigravity: [400, -227],
    },
    wire: [
      { mascot: PLUG },
      { mascot: PLUG, dx: -80, dy: 14 },
      "claude",
      "codex",
      "grok",
      { under: -215 },
      { under: 215 },
      "cursor",
      "opencode",
      "antigravity",
      { mascot: HAND },
    ],
  },
  tablet: {
    kind: "orbit",
    ref: [768, 968],
    scale: [0.8, 1.15],
    agents: {
      claude: [-250, -300],
      codex: [-318, 30],
      grok: [-215, 330],
      cursor: [215, 330],
      opencode: [318, 30],
      antigravity: [250, -300],
    },
    wire: [
      { mascot: PLUG },
      { mascot: PLUG, dx: -60, dy: 10 },
      "claude",
      "codex",
      "grok",
      { under: -90 },
      { under: 90 },
      "cursor",
      "opencode",
      "antigravity",
      { mascot: HAND },
    ],
  },
  // the cord runs down the left edge, along a zig-zag row of agents under the text, and back up the right
  phone: {
    kind: "band",
    rows: [64, 108],
    inset: 30,
    wire: [
      { mascot: PLUG },
      { side: -1, level: "plug" },
      { side: -1, level: "band" },
      "claude",
      "codex",
      "grok",
      "cursor",
      "opencode",
      "antigravity",
      { side: 1, level: "band" },
      { side: 1, level: "hand" },
      { mascot: HAND },
    ],
  },
} as const satisfies Record<string, Layout>;

export type LayoutName = keyof typeof LAYOUTS;

/** Media queries that pick a layout, checked in order. Keep in sync with Hero.module.css. */
export const LAYOUT_QUERIES: readonly (readonly [LayoutName, string])[] = [
  ["phone", "(max-width: 600px)"],
  ["tablet", "(max-width: 900px)"],
  ["desktop", "all"],
];

/** The orbit layouts, which CSS places before any script runs (see AgentNode). */
export const ORBIT_LAYOUTS = ["desktop", "tablet"] as const;
