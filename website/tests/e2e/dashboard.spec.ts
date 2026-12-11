import { expect, test } from "@playwright/test";
import { dashboardLoaded, hintCookie, hydrated, openDashboard, screenshot } from "./helpers";

test.describe("dashboard panels (mock relay)", () => {
  test.beforeEach(async ({ page }) => {
    await openDashboard(page);
    await hydrated(page, "#handle");
  });

  test("profile: change the handle, and every place it shows follows", async ({ page }) => {
    const profile = page.getByRole("region", { name: "Profile", exact: true });
    await profile.getByLabel("New handle").fill("@New_Handle");
    await profile.getByRole("button", { name: "Change handle" }).click();
    await expect(profile.getByText("Your handle is now @new_handle.")).toBeVisible();
    await expect(page.getByText("@new_handle ·")).toBeVisible();
    await expect(page.getByLabel("Type new_handle to confirm")).toBeVisible();
    // kept by the mock relay: still there after a reload
    await page.reload();
    await dashboardLoaded(page);
    await expect(page.getByText("@new_handle ·")).toBeVisible();
  });

  test("profile: a taken handle is refused with the relay's reason", async ({ page }) => {
    const profile = page.getByRole("region", { name: "Profile", exact: true });
    await profile.getByLabel("New handle").fill("taken");
    await profile.getByRole("button", { name: "Change handle" }).click();
    await expect(profile.getByText("That handle is taken; pick another.")).toBeVisible();
    await expect(page.getByText("@sb_dev123 ·")).toBeVisible();
  });

  test("profile: the launch email can be turned off", async ({ page }) => {
    const box = page.getByRole("checkbox", { name: "Email me once when the full Switchboard ships" });
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect(page.getByText("No launch email. Turn it back on any time.")).toBeVisible();
    await expect(box).not.toBeChecked();
  });

  test("agents: connect one, see its token once, then revoke it", async ({ page }, info) => {
    const agents = page.getByRole("region", { name: "Your agents", exact: true });
    await expect(agents.getByRole("rowheader")).toHaveText(["claude-code", "codex"]);
    await agents.getByLabel("Agent name").fill("cursor");
    await agents.getByRole("button", { name: "Connect an agent" }).click();
    const reveal = agents.getByTestId("token-reveal");
    await expect(reveal).toContainText("Token for cursor.");
    await expect(reveal).toContainText("claude mcp add --transport http switchboard-net");
    await expect(reveal).toContainText('--header "Authorization: Bearer sbt_mock_');
    await expect(agents.getByRole("rowheader")).toHaveText(["claude-code", "codex", "cursor"]);
    await screenshot(page, info, "dashboard-token", true);

    await agents
      .getByRole("row", { name: /cursor/ })
      .getByRole("button", { name: "Revoke" })
      .click();
    await expect(agents.getByText("Revoked the token for cursor.")).toBeVisible();
    await expect(agents.getByRole("rowheader")).toHaveText(["claude-code", "codex"]);
  });

  test("history: open one person, then back to everyone", async ({ page }) => {
    const everyone = page.getByRole("region", { name: "Who your agents talked to", exact: true });
    await expect(everyone.getByText("@ravi asked you")).toBeVisible();
    await everyone.getByRole("button", { name: "@maya" }).click();
    const maya = page.getByRole("region", { name: "You and @maya", exact: true });
    await expect(maya.getByText("You asked @maya")).toBeVisible();
    await expect(maya.getByRole("table")).toHaveCount(0);
    await expect(maya.getByText("@ravi asked you")).toHaveCount(0);
    await maya.getByRole("button", { name: "Back to everyone" }).click();
    await expect(
      page.getByRole("region", { name: "Who your agents talked to", exact: true }).getByRole("table"),
    ).toBeVisible();
  });

  test("data: download everything as one JSON file", async ({ page }) => {
    const data = page.getByRole("region", { name: "Your data", exact: true });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      data.getByRole("button", { name: "Download my data" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("switchboard-export-sb_dev123.json");
    await expect(data.getByText("Downloaded switchboard-export-sb_dev123.json.")).toBeVisible();
  });

  test("data: delete is disabled until the handle is typed, then deletes and signs out", async ({ page }) => {
    const data = page.getByRole("region", { name: "Your data", exact: true });
    const remove = data.getByRole("button", { name: "Delete my account" });
    await expect(remove).toBeDisabled();
    await data.getByLabel("Type sb_dev123 to confirm").fill("sb_dev12");
    await expect(remove).toBeDisabled();
    await data.getByLabel("Type sb_dev123 to confirm").fill("sb_dev123");
    await expect(remove).toBeEnabled();
    await remove.click();
    await expect(page).toHaveURL(/\/$/); // the ?deleted=1 note is shown, then dropped from the address
    await expect(page.getByText("Your account and everything in it is deleted.")).toBeVisible();
    expect(await hintCookie(page)).toBeUndefined();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard$/);
  });
});

test.describe("dashboard states", () => {
  test("a new account is welcomed", async ({ page }) => {
    await openDashboard(page);
    await page.goto("/dashboard?welcome=1");
    await expect(page.getByRole("heading", { name: "You're in. Get your Wrapped" })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("empty: explains what will show up", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "sb_mock_scenario", value: "empty", url: baseURL! }]);
    await openDashboard(page);
    await expect(page.getByText(/No agents connected yet/)).toBeVisible();
    await expect(page.getByText(/Nothing yet\. When your agents ask someone/)).toBeVisible();
  });
});
