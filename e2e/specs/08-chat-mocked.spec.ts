// These two mock POST /api/chat in the browser with page.route instead of scripting the fake coach.
import type { ChatResponse } from "@/domain/api";
import type { ChatMessage } from "@/domain/types";
import { addDays } from "@/lib/dates";
import { e2eToday } from "../support/data";
import { expect, test } from "../support/test";

test("a failed send shows the error and Retry, and Retry delivers it", async ({ page, chat, coach }) => {
  const said = "Ran 5 easy miles";
  const reply = "Nice easy 5. Anything else today?";
  await coach.reply(said, { text: reply });
  await page.route(
    "**/api/chat",
    (route) => route.fulfill({ status: 502, json: { error: "The coach is unavailable right now: e2e outage" } }),
    { times: 1 },
  );

  await chat.open();
  await chat.send(said);
  const error = page.getByRole("alert").filter({ hasText: "The coach is unavailable right now: e2e outage" });
  await expect(error).toBeVisible();
  await expect(chat.input).toHaveValue("");

  await error.getByRole("button", { name: "Retry" }).click();
  await expect(chat.conversation.getByText(reply, { exact: true })).toBeVisible();
  await expect(error).toHaveCount(0);
  await expect(chat.conversation.getByText(said, { exact: true })).toHaveCount(1);
});

test("a canned ChatResponse from page.route renders its card", async ({ page, chat }) => {
  const today = e2eToday();
  const at = new Date().toISOString();
  const said = "I'm away next weekend";
  const reply = "Marking it off. Save?";
  const messages: ChatMessage[] = [
    { id: "mock-user", role: "user", text: said, proposal: null, proposalStatus: null, createdAt: at },
    {
      id: "mock-coach",
      role: "assistant",
      text: reply,
      proposal: {
        type: "set_time_off",
        entries: [{ start: addDays(today, 12), end: addDays(today, 13), kind: "travel", note: "weekend away" }],
      },
      proposalStatus: "pending",
      createdAt: at,
    },
  ];
  await page.route("**/api/chat", (route) => route.fulfill({ json: { messages } satisfies ChatResponse }), { times: 1 });

  await chat.open();
  await chat.send(said);
  const card = chat.card(reply, "set_time_off");
  await expect(card).toContainText("weekend away");
  await expect(card.getByRole("button", { name: "Save" })).toBeVisible();
  // Not stored on the server, so it is gone after a reload.
  await page.reload();
  await expect(chat.conversation.getByText(reply, { exact: true })).toHaveCount(0);
});
