// Pure geometry for the hero: no DOM, so it can be unit tested.
import { AGENTS, TIMING, type AgentId, type Layout, type WirePoint } from "./data";

export type Point = { x: number; y: number };
export type Rect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};
type Stop = Point & { id?: AgentId };
export type Segment = readonly [Stop, Point, Point, Stop];

export const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

export function orbitScale(layout: Extract<Layout, { kind: "orbit" }>, width: number, height: number) {
  return clamp(Math.min(width / layout.ref[0], height / layout.ref[1]), layout.scale[0], layout.scale[1]);
}

/** Where each agent's jack sits before any drift or drag. */
export function agentBase(
  layout: Layout,
  index: number,
  width: number,
  height: number,
  textBottom: number,
): Point {
  const agent = AGENTS[index];
  if (!agent) throw new RangeError(`no agent at ${index}`);
  if (layout.kind === "orbit") {
    const [dx, dy] = layout.agents[agent.id];
    const scale = orbitScale(layout, width, height);
    return { x: width / 2 + dx * scale, y: height / 2 + dy * scale };
  }
  return {
    x: layout.inset + ((width - 2 * layout.inset) * (index + 0.5)) / AGENTS.length,
    y: textBottom + layout.rows[index % 2 ? 1 : 0],
  };
}

/** Turns the layout's wire description into real points. */
export function wirePoints(
  layout: Layout,
  agents: Readonly<Record<AgentId, Point>>,
  mascot: Rect,
  width: number,
  height: number,
  textBottom: number,
): Stop[] {
  const scale = layout.kind === "orbit" ? orbitScale(layout, width, height) : 1;
  const resolve = (point: WirePoint): Stop => {
    if (typeof point === "string") return { ...agents[point], id: point };
    if ("mascot" in point) {
      return {
        x: mascot.left + mascot.width * point.mascot[0] + (point.dx ?? 0),
        y: mascot.top + mascot.height * point.mascot[1] + (point.dy ?? 0),
      };
    }
    if ("under" in point) {
      return {
        x: width / 2 + point.under * scale,
        y: textBottom + Math.max(22, (height - textBottom) * 0.5),
      };
    }
    const level = {
      plug: mascot.top + mascot.height * 0.85,
      hand: mascot.top + mascot.height * 0.45,
      band: textBottom + 40,
    }[point.level];
    return { x: point.side < 0 ? 10 : width - 10, y: level };
  };
  return layout.wire.map(resolve);
}

/** One smooth curve through the points: centripetal Catmull-Rom, so no loops or overshoot. */
export function curve(points: readonly Stop[], width: number): Segment[] {
  const segments: Segment[] = [];
  const inside = (p: Point): Point => ({ x: clamp(p.x, 8, width - 8), y: p.y });
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p0 = points[i - 1] ?? p1;
    const p3 = points[i + 2] ?? p2;
    const d = (a: Point, b: Point) => Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y));
    const d1 = d(p0, p1);
    const d2 = d(p1, p2);
    const d3 = d(p2, p3);
    const control = (da: number, near: Point, far: Point, other: Point): Point =>
      da < 1e-3
        ? near
        : {
            x:
              (da * da * far.x - d2 * d2 * other.x + (2 * da * da + 3 * da * d2 + d2 * d2) * near.x) /
              (3 * da * (da + d2)),
            y:
              (da * da * far.y - d2 * d2 * other.y + (2 * da * da + 3 * da * d2 + d2 * d2) * near.y) /
              (3 * da * (da + d2)),
          };
    segments.push([p1, inside(control(d1, p1, p2, p0)), inside(control(d3, p2, p1, p3)), p2]);
  }
  return segments;
}

export function pathData(points: readonly Point[], segments: readonly Segment[]) {
  const first = points[0];
  if (!first) return "";
  return (
    `M${first.x} ${first.y}` +
    segments.map(([, b, c, d]) => ` C${b.x} ${b.y} ${c.x} ${c.y} ${d.x} ${d.y}`).join("")
  );
}

/**
 * Samples the curve (for the ASCII track) and measures how far along it each stop is:
 * [plug, each agent, hand].
 */
export function measure(points: readonly Point[], segments: readonly Segment[], steps = 40) {
  const samples: Point[] = points[0] ? [points[0]] : [];
  const stops = [0];
  let run = 0;
  for (const [a, b, c, d] of segments) {
    let last: Point = a;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const p = {
        x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
        y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
      };
      run += Math.hypot(p.x - last.x, p.y - last.y);
      samples.push((last = p));
    }
    if (d.id) stops.push(run);
  }
  stops.push(run);
  return { samples, stops, length: run };
}

export type Frame = {
  working: number; // agent index that is lit, or -1
  limited: number; // agents before this index are at their limit
  home: boolean; // the pulse is back at the mascot
  pulse: { at: number; from: number; opacity: number } | null;
};

export const STILL_FRAME: Frame = { working: -1, limited: 0, home: false, pulse: null };

const ease = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

export const cycleMs = (agents = AGENTS.length) =>
  TIMING.travel + TIMING.work * agents + TIMING.outro + TIMING.rest;

/** What the loop looks like `ms` into it. `stops` are distances along the cord. */
export function frameAt(ms: number, stops: readonly number[], agents = AGENTS.length): Frame {
  const total = stops[stops.length - 1] || 1;
  let clock = ((ms % cycleMs(agents)) + cycleMs(agents)) % cycleMs(agents);
  for (let leg = 0; leg < stops.length - 1; leg++) {
    const from = stops[leg]!;
    const to = stops[leg + 1]!;
    const time = (TIMING.travel * (to - from)) / total;
    if (clock < time) {
      return {
        working: -1,
        limited: leg,
        home: false,
        pulse: { at: from + (to - from) * ease(clock / time), from, opacity: Math.min(1, clock / 140) },
      };
    }
    clock -= time;
    if (leg < agents) {
      if (clock < TIMING.work) return { working: leg, limited: leg, home: false, pulse: null };
      clock -= TIMING.work;
    }
  }
  if (clock < TIMING.outro) return { working: -1, limited: agents, home: true, pulse: null };
  return STILL_FRAME;
}
