import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyCommand, FEEDBACK_MS } from "@/components/ui/CopyCommand";
import { INSTALL_COMMAND, copyMessages } from "@/content/site";
import { stubMatchMedia } from "./setup";

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => vi.useRealTimers());

const copy = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button"));
  });
};

describe("CopyCommand", () => {
  it("copies exactly the install command", async () => {
    stubMatchMedia(() => false);
    render(<CopyCommand command={INSTALL_COMMAND} />);
    expect(screen.getByText(INSTALL_COMMAND)).toBeInTheDocument();
    await copy();
    expect(writeText).toHaveBeenCalledWith("npx -y switchboard-pro install");
  });

  it('says a short "Copied" on desktop, then goes back to "Copy"', async () => {
    vi.useFakeTimers();
    stubMatchMedia(() => false);
    render(<CopyCommand command={INSTALL_COMMAND} />);
    await copy();
    expect(screen.getByRole("button")).toHaveTextContent(copyMessages.copiedDesktop);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(FEEDBACK_MS));
    expect(screen.getByRole("button")).toHaveTextContent(copyMessages.idle);
  });

  it("tells phone users to paste it on their computer", async () => {
    stubMatchMedia((query) => query.includes("max-width: 600px"));
    render(<CopyCommand command={INSTALL_COMMAND} />);
    await copy();
    expect(screen.getByRole("status")).toHaveTextContent("Copied — paste it in your computer's terminal");
  });

  it("selects the text when the clipboard is blocked", async () => {
    stubMatchMedia((query) => query.includes("max-width: 600px"));
    writeText.mockRejectedValue(new Error("NotAllowedError"));
    render(<CopyCommand command={INSTALL_COMMAND} />);
    await copy();
    expect(getSelection()?.toString()).toBe(INSTALL_COMMAND);
    expect(screen.getByRole("status")).toHaveTextContent(copyMessages.fallback);
  });

  it("centres by default, or lines up at the start", () => {
    stubMatchMedia(() => false);
    const { container } = render(
      <>
        <CopyCommand command="one" />
        <CopyCommand command="two" align="start" />
      </>,
    );
    const wraps = container.querySelectorAll("[data-align]");
    expect([...wraps].map((w) => w.getAttribute("data-align"))).toEqual(["center", "start"]);
  });

  it("two on one page each describe their button with their own status line", () => {
    stubMatchMedia(() => false);
    render(
      <>
        <CopyCommand command="one" />
        <CopyCommand command="two" />
      </>,
    );
    const [first, second] = screen.getAllByRole("button");
    const [one, two] = screen.getAllByRole("status");
    expect(first).toHaveAttribute("aria-describedby", one!.id);
    expect(second).toHaveAttribute("aria-describedby", two!.id);
    expect(one!.id).not.toBe(two!.id);
  });

  it("selects the text when there is no Clipboard API at all", async () => {
    stubMatchMedia(() => false);
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    render(<CopyCommand command={INSTALL_COMMAND} />);
    await copy();
    expect(getSelection()?.toString()).toBe(INSTALL_COMMAND);
    expect(screen.getByRole("status")).toHaveTextContent(copyMessages.fallbackDesktop);
  });
});
