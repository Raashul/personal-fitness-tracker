import { e2eToday, goalQuarter, otherQuarter } from "../support/data";
import { expect, test } from "../support/test";

const tabName = (q: string) => `${q.slice(5)} ${q.slice(0, 4)}`; // "2027-Q1" → "Q1 2027"

test("goals show quarter tabs, statuses, and at-risk quick replies that prefill the chat", async ({ page, chat }) => {
  const today = e2eToday();
  await page.goto("/goals");

  const quarters = page.getByRole("navigation", { name: "Quarters" });
  await expect(quarters.getByRole("link", { name: tabName(goalQuarter(today)) })).toHaveAttribute("aria-current", "page");

  const strength = page.getByRole("heading", { name: "Strength" }).locator("..");
  const goal = (label: string) => strength.getByRole("listitem").filter({ hasText: label }).first();

  const bench = goal("Bench 1RM");
  await expect(bench).toContainText("At risk");
  await expect(bench.getByRole("progressbar", { name: "Bench 1RM progress" })).toBeVisible();
  const replies = bench.getByRole("list", { name: "Quick replies" });
  for (const [name, words] of [
    ["Extend it", "extend the deadline"],
    ["Lower it", "lower the target"],
    ["Steeper plan", "steeper plan"],
  ]) {
    const link = replies.getByRole("link", { name });
    await expect(link).toHaveAttribute("href", new RegExp(`^/chat\\?prefill=.*${encodeURIComponent(words)}`));
  }

  const squat = goal("Squat 1RM");
  await expect(squat).toContainText("On track");
  await expect(squat.getByRole("list", { name: "Quick replies" })).toHaveCount(0);

  await replies.getByRole("link", { name: "Lower it" }).click();
  await expect(page).toHaveURL(/\/chat\?prefill=/);
  await expect(chat.input).toHaveValue("My Bench 1RM goal is at risk. Let's lower the target.");
  await expect(chat.input).toBeFocused();

  await page.goto("/goals");
  const other = otherQuarter(today);
  await page.getByRole("navigation", { name: "Quarters" }).getByRole("link", { name: tabName(other) }).click();
  await expect(page).toHaveURL(new RegExp(`/goals\\?q=${other}$`));
  await expect(page.getByRole("navigation", { name: "Quarters" }).getByRole("link", { name: tabName(other) })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const deadlift = page.getByRole("heading", { name: "Strength" }).locator("..").getByRole("listitem").filter({ hasText: "Deadlift 1RM" });
  await expect(deadlift).toContainText("No data");
  await expect(page.getByText("Bench 1RM")).toHaveCount(0);
});
