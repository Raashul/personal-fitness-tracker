import "server-only";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getSettings } from "@/db/repo";
import { today } from "@/lib/dates";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Request-time base for every data screen: db handle, settings and today's date in the user's timezone. */
export async function loadBase() {
  await connection(); // live data and "today": never prerender
  const db = await getDb();
  const settings = await getSettings(db);
  return { db, settings, today: today(settings.timezone) };
}

export function firstParam(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
