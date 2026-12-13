// `test` for specs that run signed in. Adds:
// - a session cookie, from a real POST /api/login once per worker;
// - `coach.reply(userText, reply)`: scripts the fake coach's answer to an exact user message;
// - `chat`: helpers for the chat screen.
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import type { Proposal } from "@/domain/types";
import { E2E_PASSWORD, FAKE_COACH_URL } from "./env";
import type { CoachReply } from "./fake-coach";

export { expect };

interface Coach {
  reply(userText: string, reply: CoachReply): Promise<void>;
}

const PROPOSAL_TITLE: Record<Proposal["type"], string> = {
  log_session: "Session log",
  log_weight: "Weight",
  change_week: "Week change",
  change_goals: "Goal change",
  set_records: "Current bests",
  set_time_off: "Time off",
  update_split: "Weekly split",
  replan: "Replan",
};

export class Chat {
  constructor(readonly page: Page) {}

  get input() {
    return this.page.getByRole("textbox", { name: "Message the coach" });
  }

  get conversation() {
    return this.page.getByRole("log", { name: "Conversation" });
  }

  async open() {
    await this.page.goto("/chat");
    await expect(this.input).toBeVisible();
  }

  async send(text: string) {
    await this.input.fill(text);
    await this.page.getByRole("button", { name: "Send" }).click();
  }

  /** The card the coach attached to the message that says `coachText`. */
  card(coachText: string, type: Proposal["type"]): Locator {
    return this.conversation
      .locator(":scope > div")
      .filter({ has: this.page.getByText(coachText, { exact: true }), visible: true })
      .getByRole("region", { name: PROPOSAL_TITLE[type] });
  }

  /** The "Today's plan" card: the heading's card, two divs up. */
  get todayCard() {
    return this.page.getByRole("heading", { name: /Today.s plan/ }).locator("xpath=ancestor::div[2]");
  }
}

export async function openTab(page: Page, name: "Chat" | "Week" | "Goals" | "History") {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name: name === "Chat" ? "Coach" : name })).toBeVisible();
}

export const test = base.extend<{ coach: Coach; chat: Chat }, { sessionCookie: { name: string; value: string } }>({
  sessionCookie: [
    async ({ playwright }, provide, workerInfo) => {
      const baseURL = workerInfo.project.use.baseURL;
      const api = await playwright.request.newContext({ baseURL });
      const res = await api.post("/api/login", { data: { password: E2E_PASSWORD } });
      expect(res.ok(), `login failed: ${res.status()} ${await res.text()}`).toBe(true);
      const cookie = (await api.storageState()).cookies.find((c) => c.name === "pft_session");
      if (!cookie) throw new Error("login set no pft_session cookie");
      await api.dispose();
      await provide({ name: cookie.name, value: cookie.value });
    },
    { scope: "worker" },
  ],

  context: async ({ context, sessionCookie, baseURL }, provide) => {
    // The server marks the cookie Secure (production mode); tests run over http://localhost.
    await context.addCookies([{ ...sessionCookie, url: baseURL!, httpOnly: true, secure: false, sameSite: "Lax" }]);
    await provide(context);
  },

  coach: async ({ request }, provide) => {
    await provide({
      async reply(userText, reply) {
        const res = await request.post(`${FAKE_COACH_URL}/__e2e/replies`, { data: { userText, reply } });
        expect(res.ok()).toBe(true);
      },
    });
  },

  chat: async ({ page }, provide) => {
    await provide(new Chat(page));
  },
});
