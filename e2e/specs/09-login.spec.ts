// Signed out: uses the plain Playwright `test`, without the session cookie.
import { expect, test } from "@playwright/test";
import { E2E_PASSWORD } from "../support/env";

test("signed out: redirect to login, wrong password errors, right one opens the chat", async ({ page }) => {
  await page.goto("/week");
  await expect(page).toHaveURL(/\/login\?next=%2Fweek$/);

  const password = page.getByLabel("Password");
  await password.fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Wrong password." })).toBeVisible();
  await expect(password).toHaveAttribute("aria-invalid", "true");

  await password.fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole("heading", { level: 1, name: "Coach" })).toBeVisible();
});

test("signed out: API routes answer 401", async ({ request }) => {
  const res = await request.post("/api/chat", { data: { text: "hi" } });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({ error: "Not signed in." });
});
