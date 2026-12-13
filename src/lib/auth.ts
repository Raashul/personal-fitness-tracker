// Single-user auth. The session cookie holds "<expiry ms>.<HMAC-SHA256(expiry)>", signed
// with AUTH_SECRET via Web Crypto so the same code runs in proxy.ts and route handlers.
// No "server-only" import: proxy.ts is not a React Server Components bundle.

export const SESSION_COOKIE = "pft_session";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 90; // 90 days: it's a personal phone app

const isProd = () => process.env.NODE_ENV === "production";
const encoder = new TextEncoder();

let warned = false;

/**
 * True when there is no password to check: APP_PASSWORD unset outside production.
 * Lets local dev run without setup. Production without APP_PASSWORD stays locked.
 */
export function authDisabled(): boolean {
  if (process.env.APP_PASSWORD || isProd()) return false;
  if (!warned) {
    warned = true;
    console.warn("[auth] APP_PASSWORD is not set: the app is open to anyone (development only).");
  }
  return true;
}

function secret(): string | null {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  return isProd() ? null : "dev-only-insecure-secret";
}

async function hmacKey(s: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function toBase64Url(buf: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> | null {
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Throws when AUTH_SECRET is missing in production. */
export async function createSessionToken(now: number = Date.now()): Promise<string> {
  const s = secret();
  if (!s) throw new Error("AUTH_SECRET is not set");
  const exp = String(now + SESSION_MAX_AGE_SEC * 1000);
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(s), encoder.encode(exp));
  return `${exp}.${toBase64Url(sig)}`;
}

export async function verifySessionToken(token: string | undefined, now: number = Date.now()): Promise<boolean> {
  const s = secret();
  if (!s || !token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  const sigBytes = fromBase64Url(sig);
  if (!sigBytes) return false;
  // subtle.verify compares in constant time.
  return crypto.subtle.verify("HMAC", await hmacKey(s), sigBytes, encoder.encode(exp));
}

/** Constant-time string comparison (via HMAC digests, so lengths don't leak either). */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const key = await hmacKey("compare");
  const [da, db] = await Promise.all([
    crypto.subtle.sign("HMAC", key, encoder.encode(a)),
    crypto.subtle.sign("HMAC", key, encoder.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** ok when the password matches (or auth is disabled in dev); else a status and message. */
export async function checkPassword(input: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (authDisabled()) return { ok: true };
  const expected = process.env.APP_PASSWORD;
  if (!expected || !secret()) return { ok: false, status: 500, error: "Login is not configured (APP_PASSWORD / AUTH_SECRET)." };
  return (await safeEqual(input, expected)) ? { ok: true } : { ok: false, status: 401, error: "Wrong password." };
}

export function sessionCookieOptions(maxAge: number = SESSION_MAX_AGE_SEC) {
  return { httpOnly: true, secure: isProd(), sameSite: "lax" as const, path: "/", maxAge };
}
