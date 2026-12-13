import { e2eToday } from "../support/data";
import { addPullupGoal, logWeight } from "../support/proposals";
import { expect, openTab, test } from "../support/test";

test("Fix something keeps the card and points the input at the correction", async ({ chat, coach }) => {
  const said = "Weighed in at 178.2 this morning";
  const reply = "178.2 lb today. Save it?";
  await coach.reply(said, { text: reply, proposal: logWeight(e2eToday(), 178.2) });

  await chat.open();
  await chat.send(said);
  const card = chat.card(reply, "log_weight");
  await expect(card).toContainText("178.2");

  await card.getByRole("button", { name: "Fix something" }).click();
  await expect(chat.input).toBeFocused();
  await expect(chat.input).toHaveAttribute("placeholder", /What should change\?/);
  await expect(card.getByRole("button", { name: "Save" })).toBeEnabled();
  await expect(card.getByText("Dismissed")).toHaveCount(0);
});

test("Dismiss closes the card, and it stays dismissed after a reload", async ({ page, chat, coach }) => {
  const said = "Actually log 178.0 for today";
  const reply = "178.0 lb. Save?";
  await coach.reply(said, { text: reply, proposal: logWeight(e2eToday(), 178) });

  await chat.open();
  await chat.send(said);
  const card = chat.card(reply, "log_weight");
  await card.getByRole("button", { name: "Dismiss" }).click();
  await expect(card.getByText("Dismissed", { exact: true })).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(0);

  await page.reload();
  await expect(chat.card(reply, "log_weight").getByText("Dismissed", { exact: true })).toBeVisible();
});

test("a newer card of the same type dismisses the older pending one", async ({ page, chat, coach }) => {
  const first = { said: "Weight today 177.6", reply: "177.6 lb, save?" };
  const second = { said: "Sorry, it was 177.4", reply: "177.4 lb then. Save?" };
  await coach.reply(first.said, { text: first.reply, proposal: logWeight(e2eToday(), 177.6) });
  await coach.reply(second.said, { text: second.reply, proposal: logWeight(e2eToday(), 177.4) });

  await chat.open();
  await chat.send(first.said);
  const older = chat.card(first.reply, "log_weight");
  await expect(older.getByRole("button", { name: "Save" })).toBeVisible();

  await chat.send(second.said);
  const newer = chat.card(second.reply, "log_weight");
  await expect(newer.getByRole("button", { name: "Save" })).toBeVisible();
  await expect(older.getByText("Dismissed", { exact: true })).toBeVisible();

  // The server dismissed it too, not only the client.
  await page.reload();
  await expect(chat.card(first.reply, "log_weight").getByText("Dismissed", { exact: true })).toBeVisible();
  await chat.card(second.reply, "log_weight").getByRole("button", { name: "Save" }).click();
  await expect(chat.card(second.reply, "log_weight").getByText("Saved", { exact: true })).toBeVisible();
  await expect(chat.conversation.getByText("Logged 177.4 lb.", { exact: true })).toBeVisible();

  await openTab(page, "History");
  await expect(page.getByRole("img", { name: /^Body weight in pounds, last 12 weeks\. Latest 177\.4/ })).toBeVisible();
});

test("a goal change saves; with no planner available the replan is reported as skipped", async ({ page, chat, coach }) => {
  const said = "Add a goal: 12 pull-ups this quarter";
  const reply = "Adding 12 strict pull-ups.";
  await coach.reply(said, { text: reply, proposal: addPullupGoal(e2eToday()) });

  await chat.open();
  await chat.send(said);
  const card = chat.card(reply, "change_goals");
  await card.getByRole("button", { name: "Apply" }).click();
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await expect(chat.conversation.getByText(/^Goals updated\. Couldn't replan week of/).last()).toBeVisible();

  await openTab(page, "Goals");
  await expect(page.getByRole("heading", { name: "Strength" }).locator("..")).toContainText("Pull-ups");
});
