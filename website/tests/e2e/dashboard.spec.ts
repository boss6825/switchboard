import { expect, test } from "@playwright/test";
import { dashboardLoaded, hintCookie, hydrated, openAccountDetails, openDashboard } from "./helpers";

test.describe("account details (mock relay)", () => {
  test.beforeEach(async ({ page }) => {
    await openAccountDetails(page);
    await hydrated(page, "#handle");
  });

  test("profile: change the handle, and every place it shows follows", async ({ page }) => {
    const profile = page.getByRole("region", { name: "Handle", exact: true });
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
    const profile = page.getByRole("region", { name: "Handle", exact: true });
    await profile.getByLabel("New handle").fill("taken");
    await profile.getByRole("button", { name: "Change handle" }).click();
    await expect(profile.getByText("That handle is taken; pick another.")).toBeVisible();
    await expect(page.getByText("@sb_dev123 ·")).toBeVisible();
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

test.describe("dashboard", () => {
  test("shows Wrapped and what's coming, with handle and data on account details", async ({ page }) => {
    await openDashboard(page);
    for (const panel of ["Get your Wrapped", "Coming soon"])
      await expect(page.getByRole("region", { name: panel, exact: true })).toBeVisible();
    for (const panel of ["Handle", "Your data", "Your agents", "Who your agents talked to"])
      await expect(page.getByRole("region", { name: panel, exact: true })).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /Email me/ })).toHaveCount(0);
  });

  test("notify me: asks the browser, and remembers a yes", async ({ page }) => {
    // the browser's own prompt can't be clicked by a test: stand in a browser that says yes
    await page.addInitScript(() => {
      let permission: NotificationPermission = "default";
      Object.defineProperty(window, "Notification", {
        configurable: true,
        value: {
          get permission() {
            return permission;
          },
          requestPermission: async () => (permission = "granted"),
        },
      });
      if (sessionStorage.getItem("granted")) permission = "granted";
      addEventListener("pagehide", () => permission === "granted" && sessionStorage.setItem("granted", "1"));
    });
    await openDashboard(page);
    await hydrated(page, 'main input[type="checkbox"]');
    const box = page.getByRole("checkbox", { name: "Notify me in this browser when it ships" });
    await box.check();
    await expect(page.getByText("Done. This browser will tell you when it ships.")).toBeVisible();
    await page.reload();
    await dashboardLoaded(page);
    await expect(box).toBeChecked();
  });

  test("account details links back to the dashboard", async ({ page }) => {
    await openAccountDetails(page);
    await page.getByRole("link", { name: "Back to dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("a new account is welcomed", async ({ page }) => {
    await openDashboard(page);
    await page.goto("/dashboard?welcome=1");
    await expect(page.getByRole("heading", { name: "You're in. Get your Wrapped" })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
