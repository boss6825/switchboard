// The ASCII arches behind the hero, with a clear track cut along the cord. No DOM: unit-testable.
import type { Point, Rect } from "./geometry";

export const RAMP = " .:-=+xX#8@";
export const CELL_W = 9;
export const CELL_H = 16;

/** x and half are fractions of the width; top, drop and thick are px. */
export const ARCHES = [
  { x: 0.5, half: 0.23, top: 30, drop: 230, thick: 32, power: 1 },
  { x: 0.27, half: 0.11, top: -4, drop: 270, thick: 26, power: 0.85 },
  { x: 0.73, half: 0.11, top: -4, drop: 270, thick: 26, power: 0.85 },
  { x: 0.11, half: 0.08, top: -10, drop: 250, thick: 22, power: 0.66 },
  { x: 0.89, half: 0.08, top: -10, drop: 250, thick: 22, power: 0.66 },
] as const;

export type Keepout = {
  track: readonly Point[]; // points along the cord
  clearance: number; // px kept blank around each track point
  circles: readonly { center: Point; radius: number }[]; // the jacks
  boxes: readonly Rect[]; // mascot and text, already padded
};

/** 1 for every cell the ASCII must leave empty. */
export function blockedCells(columns: number, rows: number, keepout: Keepout) {
  const blocked = new Uint8Array(columns * rows);
  const block = (
    left: number,
    top: number,
    right: number,
    bottom: number,
    test?: (x: number, y: number) => boolean,
  ) => {
    const r0 = Math.max(0, Math.floor(top / CELL_H));
    const r1 = Math.min(rows - 1, Math.floor(bottom / CELL_H));
    const c0 = Math.max(0, Math.floor(left / CELL_W));
    const c1 = Math.min(columns - 1, Math.floor(right / CELL_W));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (!test || test((c + 0.5) * CELL_W, (r + 0.5) * CELL_H)) blocked[r * columns + c] = 1;
      }
    }
  };
  const circle = (p: Point, radius: number) =>
    block(
      p.x - radius,
      p.y - radius,
      p.x + radius,
      p.y + radius,
      (x, y) => Math.hypot(x - p.x, y - p.y) <= radius,
    );
  keepout.track.forEach((p) => circle(p, keepout.clearance));
  keepout.circles.forEach(({ center, radius }) => circle(center, radius));
  keepout.boxes.forEach((r) => block(r.left, r.top, r.right, r.bottom));
  return blocked;
}

export type Glyph = { x: number; y: number; char: string; alpha: number };

/**
 * The characters to draw at time `t` (ms) on a width x height field.
 * `density` (0-1] thins the grid on small or slow devices: 1 draws every cell.
 */
export function asciiGlyphs(
  width: number,
  height: number,
  t: number,
  keepout: Keepout,
  density = 1,
): Glyph[] {
  const columns = Math.ceil(width / CELL_W);
  const rows = Math.ceil(height / CELL_H);
  const blocked = blockedCells(columns, rows, keepout);
  const stride = density >= 1 ? 1 : Math.max(1, Math.round(1 / density));
  const glyphs: Glyph[] = [];
  for (let row = 0; row < rows; row++) {
    const y = row * CELL_H;
    const fade = 1 - Math.min(1, Math.max(0, (y - 180) / 120));
    if (!fade) break;
    for (let col = 0; col < columns; col++) {
      if ((col + row) % stride || blocked[row * columns + col]) continue;
      const x = col * CELL_W;
      let v = 0;
      ARCHES.forEach((a, i) => {
        const u = (x - a.x * width) / Math.max(a.half * width, 90);
        if (Math.abs(u) >= 1) return;
        const crest = a.top + a.drop * u * u + 5 * Math.sin(t / 1700 + i * 1.7);
        const off = (y - crest) / (a.thick * (1 + Math.abs(u))); // thicker down the steep sides
        v = Math.max(v, a.power * Math.exp(-1.6 * off * off) * (1 - u ** 4));
      });
      v *= fade * (0.88 + 0.12 * Math.sin(col * 0.35 + row * 0.8 - t / 620));
      if (v < 0.1) continue;
      glyphs.push({ x, y, char: RAMP[Math.round(v * (RAMP.length - 1))]!, alpha: 0.5 + 0.5 * v });
    }
  }
  return glyphs;
}
