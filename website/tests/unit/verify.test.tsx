import { render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VerifyPanel } from "@/components/auth/VerifyPanel";
import { api, ApiError } from "@/lib/api";
import { MOCK_LINK_TOKEN, mockAccount } from "@/lib/api/mock";
import { auth } from "@/lib/auth";
import { rememberNext, signInPending } from "@/lib/auth/redirect";
import { deferred, hint, visit } from "./helpers";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  router.replace.mockReset();
  auth.forget();
});

describe("the emailed sign-in link (/auth/verify#token=...)", () => {
  it("without a token: says so, and links to a new one, asking the relay nothing", async () => {
    visit("/auth/verify");
    const verify = vi.spyOn(api, "verifyEmailSignIn");
    render(<VerifyPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This link has no sign-in code. Ask for a new link.",
    );
    expect(screen.getByRole("link", { name: "Get a new sign-in link" })).toHaveAttribute("href", "/sign-in");
    expect(verify).not.toHaveBeenCalled();
  });

  it("checks the token once, signs in, and goes to the dashboard", async () => {
    visit(`/auth/verify#token=${MOCK_LINK_TOKEN}`);
    const answer = deferred<{ account: ReturnType<typeof mockAccount>; created: boolean }>();
    const verify = vi.spyOn(api, "verifyEmailSignIn").mockReturnValue(answer.promise);
    render(<VerifyPanel />);
    expect(screen.getByRole("status")).toHaveTextContent("Checking your link…");
    // the token leaves the address bar (and history) straight away
    expect(location.hash).toBe("");
    expect(location.pathname).toBe("/auth/verify");
    answer.resolve({ account: mockAccount(), created: false });
    expect(await screen.findByText("Signed in. Taking you to the next step…")).toBeInTheDocument();
    expect(router.replace).toHaveBeenCalledWith("/dashboard");
    expect(verify).toHaveBeenCalledExactlyOnceWith(MOCK_LINK_TOKEN);
    expect(hint()).toBe("1");
  });

  it("goes back to where the sign-in started", async () => {
    rememberNext("/#wrapped");
    visit(`/auth/verify#token=${MOCK_LINK_TOKEN}`);
    vi.spyOn(api, "verifyEmailSignIn").mockResolvedValue({ account: mockAccount(), created: true });
    render(<VerifyPanel />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/#wrapped"));
    expect(signInPending()).toBe(false); // used once
  });

  it("a new account going to the dashboard gets the welcome", async () => {
    visit(`/auth/verify#token=${MOCK_LINK_TOKEN}`);
    vi.spyOn(api, "verifyEmailSignIn").mockResolvedValue({ account: mockAccount(), created: true });
    render(<VerifyPanel />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/dashboard?welcome=1"));
  });

  it("an expired or used link: the relay's reason, and a way to get a new one", async () => {
    visit("/auth/verify#token=used-token");
    render(<VerifyPanel />); // the mock relay refuses any token but its own
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This sign-in link expired or was already used; ask for a new one.",
    );
    expect(screen.getByRole("link", { name: "Get a new sign-in link" })).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
    expect(hint()).toBeUndefined();
  });

  it("a failure without a reason gets a plain message", async () => {
    visit("/auth/verify#token=x");
    vi.spyOn(api, "verifyEmailSignIn").mockRejectedValue(new ApiError("invalid_response", "bad shape", 200));
    render(<VerifyPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent("That link didn't work.");
  });

  it("posts the token only once, even when React runs effects twice", async () => {
    visit(`/auth/verify#token=${MOCK_LINK_TOKEN}`);
    const verify = vi
      .spyOn(api, "verifyEmailSignIn")
      .mockResolvedValue({ account: mockAccount(), created: false });
    render(
      <StrictMode>
        <VerifyPanel />
      </StrictMode>,
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(verify).toHaveBeenCalledTimes(1);
  });
});
