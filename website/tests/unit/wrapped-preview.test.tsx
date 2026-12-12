import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import WrappedPage from "@/app/(app)/wrapped/page";
import { wrapped } from "@/content/site";
import { mockAccount } from "@/lib/api/mock";
import { auth } from "@/lib/auth";
import { stubMatchMedia } from "./setup";

const router = { replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  stubMatchMedia(() => false);
  vi.spyOn(auth, "currentAccount").mockResolvedValue(mockAccount());
});

it("lets a signed-in visitor browse the sample deck with keys and buttons", async () => {
  const user = userEvent.setup();
  render(<WrappedPage />);
  const deck = within(await screen.findByRole("region", { name: "Sample Wrapped cards" }));
  const image = () => deck.getByRole("img");
  expect(image()).toHaveAccessibleName(/Most used coding agent/);
  await user.click(deck.getByRole("button", { name: "Previous sample" }));
  expect(image()).toHaveAccessibleName(/Typo of the year/);
  await user.keyboard("{ArrowRight}");
  expect(image()).toHaveAccessibleName(/Most used coding agent/);
  await user.click(deck.getByRole("button", { name: "Next sample" }));
  expect(image()).toHaveAccessibleName(/246 hours/);
  await user.keyboard("{ArrowLeft}");
  expect(image()).toHaveAccessibleName(/Most used coding agent/);
});

it("on a phone, tells you to paste the prompt into your coding agent", async () => {
  stubMatchMedia(() => true);
  const user = userEvent.setup();
  render(<WrappedPage />);
  const prompt = (await screen.findByText(wrapped.sayPhrase)).closest("li")!;
  await user.click(within(prompt).getByRole("button", { name: "Copy prompt" }));
  expect(await navigator.clipboard.readText()).toBe(wrapped.prompt);
  expect(within(prompt).getByRole("status")).toHaveTextContent(wrapped.preview.copied);
});

it("swipes through samples but ignores a cancelled drag", async () => {
  render(<WrappedPage />);
  const card = await screen.findByRole("img", { name: /Most used coding agent/ });
  const stack = card.parentElement!;
  stack.setPointerCapture = vi.fn();
  fireEvent.pointerDown(stack, { clientX: 160 });
  fireEvent.pointerCancel(stack);
  fireEvent.pointerUp(stack, { clientX: 10 });
  expect(card).toHaveAttribute("aria-hidden", "false");
  fireEvent.pointerDown(stack, { clientX: 160 });
  fireEvent.pointerUp(stack, { clientX: 10 });
  expect(screen.getByRole("img")).toHaveAccessibleName(/246 hours/);
});

it("reveals and selects the whole prompt when clipboard access is blocked", async () => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("blocked"));
  render(<WrappedPage />);
  await user.click(await screen.findByRole("button", { name: "Copy prompt" }));
  expect(getSelection()?.toString()).toBe(wrapped.prompt);
  expect(screen.getByText("Read full prompt").closest("details")).toHaveAttribute("open");
});
