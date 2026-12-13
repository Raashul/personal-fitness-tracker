// Voice input end to end: Chromium's fake microphone (a test tone) is recorded with MediaRecorder,
// converted to WAV in the page, sent to the real /api/transcribe, and transcribed by the fake
// coach, which answers any WAV with FAKE_TRANSCRIPT.
import { FAKE_TRANSCRIPT } from "../support/fake-coach";
import { expect, test } from "../support/test";

test.skip(({ browserName }) => browserName !== "chromium", "uses Chromium's fake microphone");
test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});

test("tap to record, ✓ transcribes into the box; ✗ and Esc throw the recording away", async ({ page, chat }) => {
  await chat.open();
  const voice = page.getByRole("group", { name: "Voice input" });
  const dictate = page.getByRole("button", { name: "Dictate" });
  const accept = voice.getByRole("button", { name: "Use what I said" });

  await chat.input.fill("Bench felt heavy.");
  await dictate.click();
  await expect(accept).toBeEnabled(); // recording
  await expect(voice).toContainText("0:01"); // the timer runs: it keeps recording without holding anything
  await accept.click();
  await expect(voice).toHaveCount(0);
  await expect(chat.input).toHaveValue(`Bench felt heavy. ${FAKE_TRANSCRIPT}`);
  await expect(chat.input).toBeFocused();

  await dictate.click();
  await expect(accept).toBeEnabled();
  await voice.getByRole("button", { name: "Cancel voice input" }).click();
  await expect(voice).toHaveCount(0);

  await dictate.click();
  await expect(accept).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(voice).toHaveCount(0);
  await expect(chat.input).toHaveValue(`Bench felt heavy. ${FAKE_TRANSCRIPT}`);

  // Enter finishes the recording too.
  await chat.input.fill("");
  await dictate.click();
  await expect(voice).toContainText("0:01");
  await page.keyboard.press("Enter");
  await expect(chat.input).toHaveValue(FAKE_TRANSCRIPT);
});

test("a failed transcription keeps the recording, and Retry sends it again", async ({ page, chat }) => {
  await page.route("**/api/transcribe", (route) => route.fulfill({ status: 502, json: { error: "Transcription failed. Try again." } }), {
    times: 1,
  });
  await chat.open();
  const voice = page.getByRole("group", { name: "Voice input" });
  await page.getByRole("button", { name: "Dictate" }).click();
  await expect(voice).toContainText("0:01");
  await voice.getByRole("button", { name: "Use what I said" }).click();

  const error = page.getByRole("alert").filter({ hasText: "Transcription failed" });
  await expect(error).toBeVisible();
  await error.getByRole("button", { name: "Retry" }).click();
  await expect(error).toHaveCount(0);
  await expect(chat.input).toHaveValue(FAKE_TRANSCRIPT);
});

test("a blocked microphone says so", async ({ page, chat, context }) => {
  await context.clearPermissions();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  await chat.open();
  await page.getByRole("button", { name: "Dictate" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Microphone access is blocked" })).toBeVisible();
});

test("finishing before any audio was captured says so instead of doing nothing", async ({ page, chat }) => {
  await page.addInitScript(() => {
    // A recorder that captures nothing, like stopping in the first instant.
    MediaRecorder.prototype.start = function () {};
    MediaRecorder.prototype.stop = function () {
      this.onstop?.(new Event("stop"));
    };
    Object.defineProperty(MediaRecorder.prototype, "state", { get: () => "recording" });
  });
  await chat.open();
  await page.getByRole("button", { name: "Dictate" }).click();
  await page.getByRole("group", { name: "Voice input" }).getByRole("button", { name: "Use what I said" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "too short" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Voice input" })).toHaveCount(0);
});
