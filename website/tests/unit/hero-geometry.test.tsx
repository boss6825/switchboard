import { describe, expect, it } from "vitest";
import { asciiGlyphs, blockedCells, CELL_H, CELL_W } from "@/lib/hero/ascii";
import { AGENTS, LAYOUTS, TIMING } from "@/lib/hero/data";
import {
  STILL_FRAME,
  agentBase,
  curve,
  cycleMs,
  frameAt,
  measure,
  orbitScale,
  pathData,
  wirePoints,
} from "@/lib/hero/geometry";

const mascot = { left: 620, top: 120, right: 740, bottom: 243, width: 120, height: 123 };

function cord(layout: keyof typeof LAYOUTS, W: number, H: number, textBottom = 590) {
  // the mascot is centred in the hero, as on the page
  const m = { ...mascot, left: W / 2 - 60, right: W / 2 + 60 };
  const at = Object.fromEntries(
    AGENTS.map((a, i) => [a.id, agentBase(LAYOUTS[layout], i, W, H, textBottom)]),
  ) as Record<(typeof AGENTS)[number]["id"], { x: number; y: number }>;
  const points = wirePoints(LAYOUTS[layout], at, m, W, H, textBottom);
  const segments = curve(points, W);
  return { points, segments, ...measure(points, segments) };
}

describe("hero geometry", () => {
  it("scales the orbit with the hero, within limits", () => {
    expect(orbitScale(LAYOUTS.desktop, 1366, 696)).toBe(1);
    expect(orbitScale(LAYOUTS.desktop, 400, 400)).toBe(0.62);
    expect(orbitScale(LAYOUTS.desktop, 4000, 4000)).toBe(1.3);
  });

  it("the cord starts at the plug, ends in the hand and passes every jack in order", () => {
    const { points, stops, length } = cord("desktop", 1366, 712);
    expect(points[0]).toMatchObject({ x: 623 + 120 * 0.06, y: 120 + 123 * 0.68 });
    expect(points.at(-1)).toMatchObject({ x: 623 + 120 * 0.9, y: 120 + 123 * 0.24 });
    expect(points.filter((p) => "id" in p && p.id).map((p) => (p as { id: string }).id)).toEqual(
      AGENTS.map((a) => a.id),
    );
    expect(stops).toHaveLength(AGENTS.length + 2);
    expect(stops.at(-1)).toBe(length);
    expect([...stops].sort((a, b) => a - b)).toEqual(stops);
  });

  it("keeps the curve inside the hero", () => {
    for (const [layout, W] of [
      ["desktop", 1366],
      ["tablet", 768],
      ["phone", 360],
    ] as const) {
      const { samples } = cord(layout, W, 900);
      for (const p of samples) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(W);
      }
    }
  });

  it("phones: a zig-zag row below the text, inside the width", () => {
    const ys = AGENTS.map((_, i) => agentBase(LAYOUTS.phone, i, 390, 900, 500).y);
    expect(ys).toEqual([564, 608, 564, 608, 564, 608]);
    const xs = AGENTS.map((_, i) => agentBase(LAYOUTS.phone, i, 390, 900, 500).x);
    expect(Math.min(...xs)).toBeGreaterThan(30);
    expect(Math.max(...xs)).toBeLessThan(360);
  });

  it("builds an SVG path", () => {
    const { points, segments } = cord("desktop", 1366, 712);
    expect(pathData(points, segments)).toMatch(/^M[\d.]+ [\d.]+( C[\d. -]+){10}$/);
    expect(pathData([], [])).toBe("");
  });
});

describe("pulse loop", () => {
  const stops = [0, 100, 200, 300, 400, 500, 600, 700];

  it("one cycle: travel, each agent works then hits its limit, home, reset", () => {
    expect(cycleMs()).toBe(TIMING.travel + TIMING.work * 6 + TIMING.outro + TIMING.rest);
    expect(frameAt(1, stops).pulse).not.toBeNull();
    const leg = TIMING.travel / 7;
    expect(frameAt(leg + 10, stops)).toMatchObject({ working: 0, limited: 0, pulse: null });
    expect(frameAt(leg * 2 + TIMING.work + 10, stops)).toMatchObject({ working: 1, limited: 1 });
    expect(frameAt(TIMING.travel + TIMING.work * 6 + 10, stops)).toMatchObject({ home: true, limited: 6 });
    expect(frameAt(cycleMs() - 10, stops)).toEqual(STILL_FRAME);
    expect(frameAt(cycleMs() + 1, stops).pulse).not.toBeNull(); // and it loops
  });

  it("the pulse never runs backwards within a leg", () => {
    let last = -1;
    for (let ms = 0; ms < TIMING.travel / 7; ms += 20) {
      const at = frameAt(ms, stops).pulse?.at ?? last;
      expect(at).toBeGreaterThanOrEqual(last);
      last = at;
    }
  });
});

describe("ASCII field", () => {
  const empty = { track: [], clearance: 20, circles: [], boxes: [] };

  it("draws arches near the top and nothing below them", () => {
    const glyphs = asciiGlyphs(1366, 330, 0, empty);
    expect(glyphs.length).toBeGreaterThan(200);
    expect(Math.max(...glyphs.map((g) => g.y))).toBeLessThan(300);
  });

  it("leaves a clear track along the cord, around jacks and around text", () => {
    const track = [{ x: 683, y: 60 }];
    const blocked = blockedCells(152, 21, {
      track,
      clearance: 20,
      circles: [{ center: { x: 100, y: 100 }, radius: 30 }],
      boxes: [{ left: 500, top: 150, right: 860, bottom: 220, width: 360, height: 70 }],
    });
    const cell = (x: number, y: number) => blocked[Math.floor(y / CELL_H) * 152 + Math.floor(x / CELL_W)];
    expect(cell(683, 60)).toBe(1);
    expect(cell(100, 100)).toBe(1);
    expect(cell(600, 180)).toBe(1);
    expect(cell(300, 300)).toBe(0);
    const glyphs = asciiGlyphs(1366, 330, 0, { ...empty, track });
    expect(glyphs.some((g) => Math.hypot(g.x + CELL_W / 2 - 683, g.y + CELL_H / 2 - 60) < 15)).toBe(false);
  });

  it("lower density draws fewer characters", () => {
    expect(asciiGlyphs(1366, 330, 0, empty, 0.5).length).toBeLessThan(
      asciiGlyphs(1366, 330, 0, empty).length * 0.6,
    );
  });
});
