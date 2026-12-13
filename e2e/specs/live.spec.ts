// @live: talks to the real coach (OpenRouter key from .env.local; a few cents per run).
// Runs only with E2E_LIVE=1 (npm run test:e2e:live). Asserts structure, never wording.
import type { Locator } from "@playwright/test";
import { e2eToday, swapDays } from "../support/data";
import { expect, test, type Chat } from "../support/test";

/** Sends `text` and waits for the coach's reply (the typing indicator is not a message). */
async function sendAndWait(chat: Chat, text: string): Promise<{ card: Locator; text: string }> {
  const messages = chat.conversation.locator(":scope > div:not([role=status])");
  const before = await messages.count();
  await chat.send(text);
  await expect(messages).toHaveCount(before + 2, { timeout: 90_000 }); // the user bubble, then the reply
  const reply = messages.last();
  return { card: reply.getByRole("region"), text: (await reply.innerText()).trim() };
}

/** Sends `first`, then answers follow-up questions with `followUps` until a card titled `title` appears. */
async function talkUntilCard(chat: Chat, first: string, followUps: string[], title: string) {
  for (const text of [first, ...followUps]) {
    const { card } = await sendAndWait(chat, text);
    if ((await card.count()) > 0) {
      await expect(card).toHaveAccessibleName(title);
      return card;
    }
  }
  throw new Error(`No "${title}" card after ${1 + followUps.length} messages`);
}

// playwright.config.ts runs these only when E2E_LIVE=1 (grep @live), and never otherwise.
test.describe("@live coach", () => {
  test("@live stated bests become a set_records card", async ({ chat }) => {
    await chat.open();
    const card = await talkUntilCard(
      chat,
      "My current bests: bench 1RM 225, squat 1RM 275, 8 strict pull-ups, longest run 10 miles.",
      ["That's everything, just save those."],
      "Current bests",
    );
    await expect(card.getByRole("button", { name: "Save" })).toBeVisible();
    await expect(card).toContainText(/225/);
    await expect(card).toContainText(/275/);
  });

  test("@live a vague log gets a follow-up question, then a session log card", async ({ chat }) => {
    await chat.open();
    const { card, text } = await sendAndWait(chat, "Did legs today.");
    expect(await card.count(), "the coach should ask before proposing a log").toBe(0);
    expect(text).toContain("?");

    const log = await talkUntilCard(
      chat,
      "Squat 3 sets of 5 at 225, all reps. Leg press 3 × 12 done. No run. That's all.",
      ["Nothing else, just save it.", "skip, save it as is"],
      "Session log",
    );
    await expect(log.getByRole("button", { name: "Save" })).toBeVisible();
    await expect(log).toContainText(/225/);
  });

  test("@live a swap request becomes a change_week card", async ({ chat }) => {
    const [a, b] = swapDays(e2eToday());
    await chat.open();
    const card = await talkUntilCard(
      chat,
      `Swap my ${a.title} and ${b.title} days this week.`,
      ["Yes, do it anyway."],
      "Week change",
    );
    await expect(card.getByRole("listitem").first()).toBeVisible();
    await expect(card.getByRole("button", { name: "Apply" })).toBeVisible();
  });
});
