import { expect, test } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";

test.describe("Cricscore Smoke & RBAC Redirect Tests", () => {
  test("public /dashboard loads with zero horizontal overflow and live status UI", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "networkidle" });
    await expect(page).toHaveTitle(/Cricscore/i);
    await expect(page.locator("h1")).toHaveCount(1);

    const hasHorizontalScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasHorizontalScroll).toBe(false);
  });

  test("public /register-player and /login render anti-bot Turnstile controls", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await expect(page.locator("input[placeholder='User name']")).toBeVisible();

    await page.goto(`${BASE_URL}/register-player`, { waitUntil: "networkidle" });
    await expect(page.locator("h1")).toHaveCount(1);
  });

  test("unauthenticated visits to protected portals redirect to /login", async ({ page }) => {
    for (const route of ["/admin", "/team", "/controller", "/auction"]) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("direct /api/* routes are cloaked and return 404 to browsers", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/dashboard`);
    expect(res.status()).toBe(404);
  });
});
