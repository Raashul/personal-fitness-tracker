import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";

export const metadata: Metadata = { title: "Sign in · Coach" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col justify-center px-6 pb-[calc(var(--safe-bottom)+24px)] pt-[calc(var(--safe-top)+24px)]">
      <div className="mb-8 flex flex-col gap-2">
        <span aria-hidden className="flex size-12 items-center justify-center rounded-2xl border border-line bg-surface">
          <svg viewBox="0 0 512 512" width="28" height="28">
            <path d="M352 168a128 128 0 1 0 0 176" fill="none" stroke="#D4F25C" strokeWidth="56" strokeLinecap="round" />
          </svg>
        </span>
        <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight">Coach</h1>
        <p className="text-sm text-muted">Your plan, adjusted every week.</p>
      </div>
      <LoginForm />
    </main>
  );
}
