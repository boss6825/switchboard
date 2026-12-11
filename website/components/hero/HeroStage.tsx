"use client";

import { useEffect, useRef, type ReactNode } from "react";
import {
  AGENTS,
  ASCII_CLEARANCE,
  ASCII_FRAME_MS,
  FLOAT_PX,
  LAYOUTS,
  LAYOUT_QUERIES,
  MAX_DPR,
  ORBIT_LAYOUTS,
  type AgentId,
  type LayoutName,
} from "@/lib/hero/data";
import {
  STILL_FRAME,
  agentBase,
  clamp,
  curve,
  frameAt,
  measure,
  pathData,
  wirePoints,
  type Frame,
  type Point,
  type Rect,
} from "@/lib/hero/geometry";
import { asciiGlyphs } from "@/lib/hero/ascii";
import { AgentNode, agentClasses } from "./AgentNode";
import styles from "./Hero.module.css";

const TAILS = [
  { length: 64, alpha: 0.22 },
  { length: 38, alpha: 0.38 },
  { length: 16, alpha: 0.7 },
] as const;

/**
 * The animated layer of the hero: the ASCII field, the patch cord, the pulse and the agent jacks.
 * The text and mascot come in as server-rendered children. Elements marked data-hero-block are kept
 * clear of ASCII, data-hero-mascot is where the cord plugs in, and data-hero-meta is where the text ends.
 */
export function HeroStage({ children }: { children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wire = useRef<SVGPathElement>(null);
  const pulse = useRef<SVGGElement>(null);
  const halo = useRef<SVGCircleElement>(null);
  const core = useRef<SVGCircleElement>(null);
  const tails = useRef<(SVGPathElement | null)[]>([]);
  const jacks = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const hero = root.current;
    const field = canvas.current;
    const cord = wire.current;
    const glow = pulse.current;
    const ctx = field?.getContext("2d");
    if (!hero || !field || !cord || !glow || !ctx) return;
    const mascot = hero.querySelector<HTMLElement>("[data-hero-mascot]");
    const meta = hero.querySelector<HTMLElement>("[data-hero-meta]");
    if (!mascot || !meta) return;

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const queries = LAYOUT_QUERIES.map(([name, query]) => [name, matchMedia(query)] as const);
    const layoutName = (): LayoutName => queries.find(([, query]) => query.matches)?.[0] ?? "desktop";
    // fewer cores or little memory: thinner ASCII and a lower canvas resolution
    const nav = navigator as Navigator & { deviceMemory?: number };
    const lowEnd = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
    const density = lowEnd ? 0.5 : 1;
    const maxDpr = lowEnd ? 1.5 : MAX_DPR;

    const nodes = AGENTS.map((agent, index) => ({
      agent,
      el: jacks.current[index] ?? null,
      phase: index * 1.7,
      offset: { x: 0, y: 0 },
      pos: { x: 0, y: 0 },
      grab: null as null | { x: number; y: number; offset: Point; pos: Point },
    }));

    const rectOf = (el: Element): Rect => {
      const h = hero.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return {
        left: r.left - h.left,
        top: r.top - h.top,
        right: r.right - h.left,
        bottom: r.bottom - h.top,
        width: r.width,
        height: r.height,
      };
    };

    let stops: number[] = [];
    let samples: Point[] = [];

    function layoutAt(t: number) {
      const W = hero!.clientWidth;
      const H = hero!.clientHeight;
      const layout = LAYOUTS[layoutName()];
      const textBottom = rectOf(meta!).bottom;
      const mascotRect = rectOf(mascot!);
      const still = reduced.matches;
      const at = {} as Record<AgentId, Point>;
      nodes.forEach((n, i) => {
        const base = agentBase(layout, i, W, H, textBottom);
        const float = still || n.grab ? 0 : FLOAT_PX;
        const dx = n.offset.x + float * Math.sin(t / 1900 + n.phase);
        const dy = n.offset.y + float * Math.cos(t / 2300 + n.phase);
        n.pos = { x: base.x + dx, y: base.y + dy };
        at[n.agent.id] = n.pos;
        if (!n.el) return;
        // orbit jacks are already placed by CSS, so they only move by the offset
        n.el.style.translate = layout.kind === "orbit" ? `${dx}px ${dy}px` : `${n.pos.x}px ${n.pos.y}px`;
        n.el.classList.toggle(agentClasses.placed, true);
      });
      const points = wirePoints(layout, at, mascotRect, W, H, textBottom);
      const segments = curve(points, W);
      cord!.setAttribute("d", pathData(points, segments));
      const measured = measure(points, segments);
      samples = measured.samples;
      // the browser's own length can differ slightly from our sampling; scale the stops to it
      const real = cord!.getTotalLength() / (measured.length || 1);
      stops = measured.stops.map((v) => v * real);
    }

    function movePulse(frame: Frame) {
      const p = frame.pulse;
      glow!.style.opacity = p ? String(p.opacity) : "0";
      if (!p) return;
      const point = cord!.getPointAtLength(p.at);
      for (const c of [halo.current, core.current]) {
        c?.setAttribute("cx", String(point.x));
        c?.setAttribute("cy", String(point.y));
      }
      const total = stops[stops.length - 1] ?? 0;
      const d = cord!.getAttribute("d") ?? "";
      TAILS.forEach((tail, i) => {
        const path = tails.current[i];
        if (!path) return;
        const length = Math.min(tail.length, p.at - p.from); // never back past the last agent
        path.setAttribute("d", d);
        path.style.strokeDasharray = `${length} ${total + 100}`;
        path.style.strokeDashoffset = String(length - p.at);
        path.style.opacity = length > 1 ? String(tail.alpha) : "0";
      });
    }

    function paint(frame: Frame) {
      nodes.forEach((n, i) => {
        n.el?.classList.toggle(agentClasses.working, i === frame.working);
        n.el?.classList.toggle(agentClasses.limited, i < frame.limited);
      });
      mascot!.dataset.glow = String(frame.home);
      movePulse(frame);
    }

    function drawAscii(t: number) {
      const W = field!.clientWidth;
      const H = field!.clientHeight;
      const ratio = Math.min(devicePixelRatio || 1, maxDpr);
      if (field!.width !== Math.round(W * ratio) || field!.height !== Math.round(H * ratio)) {
        field!.width = Math.round(W * ratio);
        field!.height = Math.round(H * ratio);
      }
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx!.clearRect(0, 0, W, H);
      ctx!.font = `700 13px ${getComputedStyle(hero!).getPropertyValue("--mono")}`;
      ctx!.textBaseline = "top";
      const pad = (r: Rect): Rect => ({
        left: r.left - 12,
        top: r.top - 12,
        right: r.right + 12,
        bottom: r.bottom + 12,
        width: r.width + 24,
        height: r.height + 24,
      });
      const glyphs = asciiGlyphs(
        W,
        H,
        t,
        {
          track: samples,
          clearance: ASCII_CLEARANCE,
          circles: nodes.map((n) => ({ center: n.pos, radius: (n.el?.offsetWidth ?? 60) / 2 + 14 })),
          boxes: Array.from(hero!.querySelectorAll("[data-hero-block]"), (el) => pad(rectOf(el))),
        },
        density,
      );
      for (const g of glyphs) {
        ctx!.fillStyle = `rgba(30, 215, 96, ${g.alpha})`; // overall strength: --ascii-opacity
        ctx!.fillText(g.char, g.x, g.y);
      }
    }

    /* run: one requestAnimationFrame loop, stopped while the hero is off screen or the tab is hidden */
    let clock = 0;
    let last: number | null = null;
    let asciiAt = -Infinity;
    let raf = 0;
    let onScreen = true;

    const render = () => {
      hero.classList.toggle(styles.still!, reduced.matches);
      layoutAt(clock);
      paint(reduced.matches ? STILL_FRAME : frameAt(clock, stops));
    };
    const refresh = () => {
      render();
      drawAscii(clock);
    };
    const tick = (now: number) => {
      raf = 0;
      if (last !== null) clock += Math.min(now - last, 100); // no jump after a pause
      last = now;
      render();
      if (now - asciiAt > ASCII_FRAME_MS) {
        asciiAt = now;
        drawAscii(clock);
      }
      start();
    };
    const running = () => onScreen && document.visibilityState === "visible" && !reduced.matches;
    function start() {
      if (!raf && running()) raf = requestAnimationFrame(tick);
    }
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      last = null;
    };
    const update = () => {
      if (running()) start();
      else {
        stop();
        refresh();
      }
    };

    const observer = new IntersectionObserver((entries) => {
      onScreen = entries.some((entry) => entry.isIntersecting);
      update();
    });
    observer.observe(hero);

    const relayout = () => {
      nodes.forEach((n) => (n.offset = { x: 0, y: 0 }));
      refresh();
    };

    /* drag a jack: the cord follows */
    const cleanups = nodes.map((n) => {
      const el = n.el;
      if (!el) return () => {};
      const down = (e: PointerEvent) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        n.grab = { x: e.clientX, y: e.clientY, offset: { ...n.offset }, pos: { ...n.pos } };
        el.classList.add(agentClasses.held);
      };
      const move = (e: PointerEvent) => {
        if (!n.grab) return;
        const half = el.offsetWidth / 2;
        const x = clamp(n.grab.pos.x + e.clientX - n.grab.x, half, hero.clientWidth - half);
        const y = clamp(n.grab.pos.y + e.clientY - n.grab.y, half, hero.clientHeight - half);
        n.offset = { x: n.grab.offset.x + x - n.grab.pos.x, y: n.grab.offset.y + y - n.grab.pos.y };
        refresh();
      };
      const up = () => {
        n.grab = null;
        el.classList.remove(agentClasses.held);
      };
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointermove", move);
      el.addEventListener("lostpointercapture", up);
      return () => {
        el.removeEventListener("pointerdown", down);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("lostpointercapture", up);
      };
    });

    addEventListener("resize", relayout);
    document.addEventListener("visibilitychange", update);
    reduced.addEventListener("change", update);
    queries.forEach(([, query]) => query.addEventListener("change", relayout));
    document.fonts?.ready.then(refresh).catch(() => {});
    refresh();
    start();

    return () => {
      stop();
      observer.disconnect();
      cleanups.forEach((fn) => fn());
      removeEventListener("resize", relayout);
      document.removeEventListener("visibilitychange", update);
      reduced.removeEventListener("change", update);
      queries.forEach(([, query]) => query.removeEventListener("change", relayout));
    };
  }, []);

  return (
    <header ref={root} id="start" className={styles.hero}>
      <canvas ref={canvas} className={styles.ascii} aria-hidden="true" />
      <svg className={styles.patch} aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id="pulse-glow">
            <stop className={styles.glowStop} offset="0" stopOpacity=".85" />
            <stop className={styles.glowStop} offset=".45" stopOpacity=".28" />
            <stop className={styles.glowStop} offset="1" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path ref={wire} className={styles.wire} data-testid="hero-wire" />
        <g ref={pulse} className={styles.pulse} data-testid="hero-pulse">
          {TAILS.map((tail, i) => (
            <path
              key={tail.length}
              ref={(el) => {
                tails.current[i] = el;
              }}
              className={styles.tail}
            />
          ))}
          <circle ref={halo} className={styles.halo} r="17" />
          <circle ref={core} r="4.5" />
        </g>
      </svg>

      {children}

      <div className={styles.agents} aria-hidden="true">
        {AGENTS.map((agent, i) => (
          <AgentNode
            key={agent.id}
            agent={agent}
            orbits={ORBIT_LAYOUTS.map((name) => LAYOUTS[name].agents[agent.id])}
            ref={(el) => {
              jacks.current[i] = el;
            }}
          />
        ))}
      </div>
    </header>
  );
}
