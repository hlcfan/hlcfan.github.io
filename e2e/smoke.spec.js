import { test, expect } from "@playwright/test";

// The first frames compile shaders. On a software renderer that can take a while.
const READY = { timeout: 60000 };

test("home page starts the coast scene", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator("body.ready")).toHaveCount(1, READY);
  await expect(page.locator("#biking")).toBeVisible();
  await expect(page.locator("#speed")).not.toHaveText("0");
  expect(errors).toEqual([]);
});

test("the nav links to real pages", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "About", exact: true })).toHaveAttribute("href", "/about/");
  await expect(page.getByRole("link", { name: "RSS", exact: true })).toHaveAttribute("href", "/feed.xml");
  await page.getByRole("link", { name: "Posts", exact: true }).click();
  await expect(page).toHaveURL(/\/posts\/$/);
  await expect(page.locator(".post-list a").first()).toBeVisible();
});

test("without WebGL the nav stays visible and the loading text goes away", async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      return type.startsWith("webgl") ? null : orig.call(this, type, ...rest);
    };
  });
  await page.goto("/");
  await expect(page.locator("body.biking-failed")).toHaveCount(1);
  await expect(page.locator(".loading")).toBeHidden();
  await expect(page.locator(".hud")).toBeHidden();
  await expect(page.getByRole("link", { name: "Posts", exact: true })).toBeVisible();
});

test("H hides the text and brings it back", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("body.ready")).toHaveCount(1, READY);
  await page.keyboard.press("h");
  await expect(page.locator("body.ui-hidden")).toHaveCount(1);
  await page.keyboard.press("h");
  await expect(page.locator("body.ui-hidden")).toHaveCount(0);
});

test("existing URLs still resolve", async ({ request }) => {
  for (const url of ["/posts/", "/about/", "/domains/", "/desk/", "/category/tech.html", "/feed.xml", "/assets/main.css", "/assets/biking/models/rider.glb"]) {
    const res = await request.get(url);
    expect(res.status(), url).toBe(200);
  }
});
