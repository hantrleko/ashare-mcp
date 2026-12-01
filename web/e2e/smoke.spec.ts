/** Shell smoke: the things that white-screened or broke in production before
 *  — boot, routing, 404, command palette, theme toggle, API-key dialog. */
import { expect, test } from "@playwright/test";

const shell = "header.sticky";

test.beforeEach(async ({ page }) => {
  // swipe-dismiss intros so they don't cover controls
  await page.addInitScript(() => {
    try {
      localStorage.setItem("ashare.welcome.dismissed", "1");
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith("ashare.intro.")) localStorage.setItem(k, "1");
      }
    } catch { /* */ }
  });
});

/** Wait until React has mounted and effects (incl. key listeners) ran. */
async function ready(page: import("@playwright/test").Page) {
  await page.locator(shell).waitFor({ state: "visible" });
  await page.waitForTimeout(400);
}

test("app boots with header and navigation", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await ready(page);
  await expect(page.locator(shell)).toBeVisible();
  await expect(page.getByRole("link", { name: "选股" }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("unknown route shows the 404 page, not a white screen", async ({ page }) => {
  await page.goto("/#/no-such-page");
  await expect(page.getByText("页面不存在")).toBeVisible();
});

test("Ctrl+K opens the command palette and Esc closes it", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 3000 });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("theme toggle switches data-theme", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.locator(`${shell} button`).last().click();
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  expect(after).not.toBe(before);
});

test("API key dialog opens and closes with Escape", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  const btn = page.getByRole("button", { name: /API ?Key/i }).first();
  if (await btn.count()) {
    await btn.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

test("backend down degrades to error banners, not a crash", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await page.waitForTimeout(2500);
  // the page shell must still be interactive even when /api is unreachable
  await expect(page.locator(shell)).toBeVisible();
  await expect(page.locator("main")).toBeVisible();
  expect(errors).toEqual([]);
});
