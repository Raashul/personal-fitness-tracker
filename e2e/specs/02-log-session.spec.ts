import { e2eToday, TODAY_TITLE } from "../support/data";
import { logTodaysBench } from "../support/proposals";
import { expect, openTab, test } from "../support/test";

test("a saved session log marks today done on Chat, Week and History", async ({ page, chat, coach }) => {
  const said = "Bench day done: 185 for 5, 5, 5";
  const reply = "Nice, all sets at 185. Look right?";
  await coach.reply(said, { text: reply, proposal: logTodaysBench(e2eToday()) });

  await chat.open();
  await expect(chat.todayCard).toContainText("Today");
  await chat.send(said);
  await expect(chat.conversation.getByText(said, { exact: true })).toBeVisible();

  const card = chat.card(reply, "log_session");
  await expect(card).toContainText(TODAY_TITLE);
  await expect(card).toContainText("“felt smooth”");
  await card.getByRole("button", { name: "Save" }).click();

  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(0);
  await expect(chat.conversation.getByText(/^Saved\./)).toBeVisible(); // the templated follow-up
  await expect(chat.todayCard).toContainText("Done");

  // It was stored, not just shown.
  await page.reload();
  await expect(chat.card(reply, "log_session").getByText("Saved", { exact: true })).toBeVisible();

  await openTab(page, "Week");
  const todayRow = page.getByRole("region", { name: "This week", exact: true }).locator('li[aria-current="date"]');
  await expect(todayRow).toContainText(TODAY_TITLE);
  await expect(todayRow).toContainText("Done");

  await openTab(page, "History");
  const recent = page.getByRole("heading", { name: "Recent sessions" }).locator("..");
  await expect(recent.getByText(TODAY_TITLE).first()).toBeVisible();
});
