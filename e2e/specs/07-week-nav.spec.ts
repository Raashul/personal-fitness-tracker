import { formatWeekRange } from "@/components/format";
import { addDays, weekStartOf } from "@/lib/dates";
import { e2eToday, LAST_WEEK_SUMMARY, THIS_WEEK_SUMMARY } from "../support/data";
import { expect, test } from "../support/test";

test("week navigation: previous, back to this week, next", async ({ page }) => {
  const weekStart = weekStartOf(e2eToday());
  const range = (start: string) => formatWeekRange(start, addDays(start, 6));
  const header = page.locator("header").filter({ visible: true });
  const back = page.getByRole("link", { name: "Back to this week" });
  const weeks = page.getByRole("navigation", { name: "Weeks" });

  await page.goto("/week");
  await expect(header).toContainText(range(weekStart));
  await expect(page.getByText(THIS_WEEK_SUMMARY)).toBeVisible();
  await expect(back).toHaveCount(0);

  await weeks.getByRole("link", { name: "Previous week" }).click();
  await expect(page).toHaveURL(new RegExp(`/week\\?week=${addDays(weekStart, -7)}$`));
  await expect(header).toContainText(range(addDays(weekStart, -7)));
  await expect(page.getByText(LAST_WEEK_SUMMARY)).toBeVisible();

  await back.click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.getByText(THIS_WEEK_SUMMARY)).toBeVisible();
  await expect(back).toHaveCount(0);

  await weeks.getByRole("link", { name: "Next week" }).click();
  await expect(page).toHaveURL(new RegExp(`/week\\?week=${addDays(weekStart, 7)}$`));
  await expect(header).toContainText(range(addDays(weekStart, 7)));
  await expect(page.getByText(/No plan yet\./)).toBeVisible();

  await weeks.getByRole("link", { name: "Previous week" }).click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(header).toContainText(range(weekStart));
});
