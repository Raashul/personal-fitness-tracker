import { NextResponse } from "next/server";
import { LoginRequest } from "@/domain/api";
import { checkPassword, createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { handle, jsonError, readBody } from "../_lib/http";

export async function POST(req: Request) {
  return handle(async () => {
    const { password } = await readBody(req, LoginRequest);
    const check = await checkPassword(password);
    if (!check.ok) return jsonError(check.status, check.error);
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, await createSessionToken(), sessionCookieOptions());
    return res;
  });
}
