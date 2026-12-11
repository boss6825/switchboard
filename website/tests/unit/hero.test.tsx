import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HeroStage } from "@/components/hero/HeroStage";
import { AGENTS } from "@/lib/hero/data";
import { stubMatchMedia } from "./setup";

/* jsdom has no layout, canvas or SVG geometry: give the hero just enough to run */
let observerCallback: IntersectionObserverCallback = () => {};
const raf = vi.fn<(cb: FrameRequestCallback) => number>();
const caf = vi.fn();

beforeEach(() => {
  raf.mockReset().mockReturnValue(1);
  caf.mockReset();
  vi.stubGlobal("requestAnimationFrame", raf);
  vi.stubGlobal("cancelAnimationFrame", caf);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  const ctx = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillText: vi.fn(),
    font: "",
    textBaseline: "",
    fillStyle: "",
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  Object.assign(SVGElement.prototype, {
    getTotalLength: () => 1000,
    getPointAtLength: (at: number) => ({ x: at, y: 0 }),
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1366);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(712);
  setVisibility("visible");
});

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
}

function renderHero() {
  return render(
    <HeroStage>
      <img data-hero-mascot data-hero-block alt="mascot" />
      <h1 data-hero-block>Connect</h1>
      <div data-hero-meta data-hero-block>
        meta
      </div>
    </HeroStage>,
  );
}

const observe = (isIntersecting: boolean) =>
  act(() => observerCallback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver));

describe("Hero", () => {
  it("renders a jack for every agent, and draws the cord", () => {
    stubMatchMedia((q) => q === "all");
    const { container } = renderHero();
    const jacks = container.querySelectorAll("[data-agent]");
    expect([...jacks].map((el) => el.getAttribute("data-agent"))).toEqual(AGENTS.map((a) => a.id));
    AGENTS.forEach((agent) => expect(screen.getByTitle(agent.name)).toBeInTheDocument());
    expect(screen.getByTestId("hero-wire").getAttribute("d")).toMatch(/^M[\d.-]+ [\d.-]+ C/);
  });

  it("starts the animation loop when motion is allowed", () => {
    stubMatchMedia((q) => q === "all");
    renderHero();
    expect(raf).toHaveBeenCalled();
  });

  it("with reduced motion: a still, fully lit cord, no pulse and no loop", () => {
    stubMatchMedia((q) => q === "all" || q.includes("prefers-reduced-motion"));
    const { container } = renderHero();
    expect(raf).not.toHaveBeenCalled();
    expect(container.querySelector("header")!.className).toMatch(/still/);
    expect(screen.getByTestId("hero-pulse").style.opacity).toBe("0");
    expect(screen.getByTestId("hero-wire").getAttribute("d")).toBeTruthy();
    expect(container.querySelectorAll("[class*=working]").length).toBe(0);
  });

  it("stops when scrolled off screen and starts again when back", () => {
    stubMatchMedia((q) => q === "all");
    renderHero();
    observe(false);
    expect(caf).toHaveBeenCalled();
    raf.mockClear();
    observe(true);
    expect(raf).toHaveBeenCalledTimes(1);
  });

  it("stops while the tab is hidden", () => {
    stubMatchMedia((q) => q === "all");
    renderHero();
    caf.mockClear();
    setVisibility("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(caf).toHaveBeenCalled();
    raf.mockClear();
    setVisibility("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(raf).toHaveBeenCalledTimes(1);
  });

  it("runs frames: agents light up and the ASCII is drawn", () => {
    stubMatchMedia((q) => q === "all");
    const { container } = renderHero();
    const ctx = HTMLCanvasElement.prototype.getContext("2d") as unknown as {
      fillText: ReturnType<typeof vi.fn>;
    };
    // drive the loop by hand: 5 s in, past the first agent
    let now = 0;
    for (let i = 0; i < 80; i++) {
      const tick = raf.mock.calls.at(-1)?.[0];
      act(() => tick?.((now += 64)));
    }
    expect(container.querySelectorAll("[class*=limited]").length).toBeGreaterThan(0);
    expect(ctx.fillText).toHaveBeenCalled();
  });

  it("uses the phone layout on narrow screens and places the jacks", () => {
    stubMatchMedia((q) => q.includes("max-width: 600px") || q.includes("max-width: 900px") || q === "all");
    const { container } = renderHero();
    const jack = container.querySelector("[data-agent]") as HTMLElement;
    expect(jack.className).toMatch(/placed/);
    expect(jack.style.translate).toMatch(/px/);
  });
});
