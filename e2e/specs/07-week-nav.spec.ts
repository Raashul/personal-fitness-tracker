import { formatWeekRange } from "@/components/format";
import { addDays, weekStartOf } from "@/lib/dates";
import { e2eToday, LAST_WEEK_SUMMARY, NEXT_WEEK_SUMMARY, THIS_WEEK_SUMMARY } from "../support/data";
import { expect, test } from "../support/test";

const range = (start: string) => formatWeekRange(start, addDays(start, 6));
const threeWeeks = (start: string) => formatWeekRange(start, addDays(start, 20));

test("three weeks stacked: load chips, unplanned week, expandable days", async ({ page }) => {
  const weekStart = weekStartOf(e2eToday());
  const week = (name: string) => page.getByRole("region", { name, exact: true });
  const thisWeek = week("This week");
  const nextWeek = week("Next week");
  const thirdWeek = week(range(addDays(weekStart, 14)));

  await page.goto("/week");
  await expect(page.locator("header").filter({ visible: true })).toContainText(threeWeeks(weekStart));

  await expect(thisWeek).toContainText(THIS_WEEK_SUMMARY);
  await expect(thisWeek.locator("ol > li")).toHaveCount(7);
  await expect(thisWeek.getByText("Projected", { exact: true })).toHaveCount(0);
  const todayRow = thisWeek.locator('li[aria-current="date"]');
  await expect(todayRow.locator("details")).toHaveAttribute("open", "");
  await expect(todayRow.getByText("Bench press")).toBeVisible();

  await expect(nextWeek).toContainText(NEXT_WEEK_SUMMARY);
  await expect(nextWeek.locator("ol > li")).toHaveCount(7);
  await expect(nextWeek.getByText("Projected", { exact: true })).toBeVisible();
  await expect(nextWeek.getByText("Heavy", { exact: true })).toBeVisible();
  const chest = nextWeek.locator("ol > li").filter({ hasText: "Chest + Tri" });
  await expect(chest.getByText("Bench press")).toBeHidden();
  await chest.locator("summary").click();
  await expect(chest.getByText("Bench press")).toBeVisible();

  await expect(thirdWeek).toContainText("Not planned yet");
  await expect(thirdWeek.getByText("Projected", { exact: true })).toBeVisible();
  await expect(thirdWeek.getByRole("link", { name: "Ask the coach to plan ahead" })).toHaveAttribute("href", "/chat");
});

test("week navigation: previous, back to this week, next", async ({ page }) => {
  const weekStart = weekStartOf(e2eToday());
  const header = page.locator("header").filter({ visible: true });
  const back = page.getByRole("link", { name: "Back to this week" });
  const weeks = page.getByRole("navigation", { name: "Weeks" });
  const week = (name: string) => page.getByRole("region", { name, exact: true });

  await page.goto("/week");
  await expect(header).toContainText(threeWeeks(weekStart));
  await expect(back).toHaveCount(0);

  await weeks.getByRole("link", { name: "Previous week" }).click();
  await expect(page).toHaveURL(new RegExp(`/week\\?week=${addDays(weekStart, -7)}$`));
  await expect(header).toContainText(threeWeeks(addDays(weekStart, -7)));
  await expect(week(range(addDays(weekStart, -7)))).toContainText(LAST_WEEK_SUMMARY);
  await expect(week("This week")).toContainText(THIS_WEEK_SUMMARY);

  await back.click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(week("This week")).toContainText(THIS_WEEK_SUMMARY);
  await expect(back).toHaveCount(0);

  await weeks.getByRole("link", { name: "Next week" }).click();
  await expect(page).toHaveURL(new RegExp(`/week\\?week=${addDays(weekStart, 7)}$`));
  await expect(header).toContainText(threeWeeks(addDays(weekStart, 7)));
  await expect(week("This week")).toHaveCount(0);
  await expect(week("Next week")).toContainText(NEXT_WEEK_SUMMARY);
  await expect(week(range(addDays(weekStart, 21)))).toContainText("Not planned yet");

  await weeks.getByRole("link", { name: "Previous week" }).click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(header).toContainText(threeWeeks(weekStart));
});
