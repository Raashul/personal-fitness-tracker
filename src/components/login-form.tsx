"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { LoginRequest } from "@/domain/api";
import { readError } from "./chat/read-error";

export function LoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password || pending) return;
    setPending(true);
    setError(null);
    try {
      const body: LoginRequest = { password };
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        router.replace("/chat");
        router.refresh();
        return;
      }
      setError(res.status === 401 ? "Wrong password." : await readError(res));
    } catch {
      setError("No connection. Try again.");
    }
    setPending(false);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <label htmlFor="password" className="text-sm font-medium text-muted">
        Password
      </label>
      <input
        id="password"
        type="password"
        name="password"
        autoComplete="current-password"
        autoFocus
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "login-error" : undefined}
        className="min-h-12 rounded-xl border border-line bg-surface px-4 text-base text-ink placeholder:text-label focus:border-accent-line focus:outline-none"
      />
      {error ? (
        <p id="login-error" role="alert" className="text-sm text-warn">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={!password || pending}
        className="mt-2 min-h-12 rounded-xl bg-accent text-base font-semibold text-on-accent transition-opacity disabled:opacity-50"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
