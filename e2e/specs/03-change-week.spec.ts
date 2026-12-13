import { formatDay } from "@/components/format";
import { weekDates, weekStartOf } from "@/lib/dates";
import { e2eToday, swapDays } from "../support/data";
import { SWAP_CONCERN, swapWeekDays } from "../support/proposals";
import { expect, openTab, test } from "../support/test";

test("a week change card shows before → after and the concern, and Week reflects the swap", async ({ page, chat, coach }) => {
  const today = e2eToday();
  const [a, b] = swapDays(today);
  const said = `Swap ${a.title} and ${b.title} this week`;
  const reply = "Done, swapped. One heads-up.";
  await coach.reply(said, { text: reply, proposal: swapWeekDays(today) });

  await chat.open();
  await chat.send(said);
  const card = chat.card(reply, "change_week");
  await expect(card).toBeVisible();

  // One row per changed day: the day, what was planned (filled in by the server) → what it becomes.
  const rows = card.getByRole("list").first().locator(":scope > li");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(formatDay(a.date));
  await expect(rows.nth(0)).toContainText(`${a.title}${b.title}`);
  await expect(rows.nth(1)).toContainText(formatDay(b.date));
  await expect(rows.nth(1)).toContainText(`${b.title}${a.title}`);
  await expect(card).toContainText(SWAP_CONCERN);

  await card.getByRole("button", { name: "Apply" }).click();
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await expect(chat.conversation.getByText(/^Week updated\./)).toBeVisible();

  await openTab(page, "Week");
  const days = page.getByRole("region", { name: "This week", exact: true }).locator("ol > li");
  const dates = weekDates(weekStartOf(today));
  await expect(days).toHaveCount(7);
  await expect(days.nth(dates.indexOf(a.date))).toContainText(b.title);
  await expect(days.nth(dates.indexOf(b.date))).toContainText(a.title);
});
