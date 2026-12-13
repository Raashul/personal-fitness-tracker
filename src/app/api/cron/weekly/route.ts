// Saturday-night replan of next week and the two after it. Vercel Cron calls GET with "Authorization: Bearer $CRON_SECRET".
import type { CronWeeklyResponse } from "@/domain/api";
import { getDb } from "@/db/client";
import { addDays, weekStartOf } from "@/lib/dates";
import { safeEqual } from "@/lib/auth";
import { replanWeeks } from "@/lib/proposals/apply";
import { handle, HttpError, todayFor } from "../../_lib/http";

export const maxDuration = 300;

async function run(req: Request): Promise<Response> {
  return handle(async () => {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new HttpError(500, "CRON_SECRET is not set.");
    if (!(await safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`))) {
      throw new HttpError(401, "Bad cron secret.");
    }
    const db = await getDb();
    const today = await todayFor(db);
    const weekStart = addDays(weekStartOf(today), 7);
    const [plan] = await replanWeeks(db, weekStart, {
      reason: "weekly review",
      source: "weekly",
      today,
      through: addDays(weekStart, 14),
    });
    return Response.json({ weekStart, planId: plan.id } satisfies CronWeeklyResponse);
  });
}

export const GET = run;
export const POST = run;
