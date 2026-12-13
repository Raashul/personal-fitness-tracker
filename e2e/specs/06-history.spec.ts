import { expect, test } from "../support/test";

test("history switches movements and labels its charts", async ({ page }) => {
  await page.goto("/history");
  const movement = page.getByRole("navigation", { name: "Movement" });
  await expect(movement.getByRole("link", { name: "Bench" })).toHaveAttribute("aria-current", "page");

  await expect(page.getByRole("img", { name: /^Bench, Est\. 1RM · weekly best, last 12 weeks\. Latest \d+/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Body weight in pounds, last 12 weeks\. Latest \d+/ })).toBeVisible();

  await movement.getByRole("link", { name: "Squat" }).click();
  await expect(page).toHaveURL(/\/history\?m=squat$/);
  await expect(movement.getByRole("link", { name: "Squat" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("img", { name: /^Squat, Est\. 1RM · weekly best, last 12 weeks\. Latest \d+/ })).toBeVisible();

  await movement.getByRole("link", { name: "Long run" }).click();
  await expect(page).toHaveURL(/\/history\?m=long_run$/);
  await expect(page.getByRole("img", { name: "Long run, Longest run · mi, last 12 weeks: no data yet" })).toBeVisible();
});
