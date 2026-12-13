// Runs first in each project (files run in name order, one at a time): the chat is still empty.
import { TODAY_TITLE } from "../support/data";
import { expect, test } from "../support/test";

test("empty chat shows the coach intro and today's plan", async ({ page, chat }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole("heading", { level: 1, name: "Coach" })).toBeVisible();

  await expect(chat.conversation).toContainText("Hey, I'm your coach.");
  await expect(chat.conversation).toContainText("Bench and squat 1RM");

  await expect(chat.todayCard).toContainText(TODAY_TITLE);
  await expect(chat.todayCard).toContainText("Today");
  await expect(chat.input).toHaveAttribute("placeholder", "Tell the coach anything…");
  await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
});
