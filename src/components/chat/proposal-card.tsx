"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ApplyProposalResponse, DismissProposalResponse } from "@/domain/api";
import type { ChatMessage, Proposal } from "@/domain/types";
import { CheckIcon } from "../icons";
import { PROPOSAL_ACTION, PROPOSAL_TITLE, ProposalBody, type ProposalLookups } from "./proposal-bodies";
import { readError } from "./read-error";

export function ProposalCard({
  message,
  proposal,
  lookups,
  onResolved,
  onFix,
}: {
  message: ChatMessage;
  proposal: Proposal;
  lookups: ProposalLookups;
  onResolved: (message: ChatMessage, followUp: ChatMessage | null) => void;
  onFix: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"apply" | "dismiss" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = message.proposalStatus ?? "pending";

  async function act(kind: "apply" | "dismiss") {
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch(`/api/proposals/${encodeURIComponent(message.id)}/${kind}`, { method: "POST" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      if (kind === "apply") {
        const data = (await res.json()) as ApplyProposalResponse;
        onResolved(data.message, data.followUp);
        router.refresh();
      } else {
        const data = (await res.json()) as DismissProposalResponse;
        onResolved(data.message, null);
      }
    } catch {
      setError("No connection. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const tone =
    status === "applied"
      ? "border-accent-line bg-accent-surface"
      : status === "dismissed"
        ? "border-line bg-surface opacity-60"
        : "border-line bg-surface";

  return (
    <section aria-label={PROPOSAL_TITLE[proposal.type]} className={`mt-2 rounded-2xl border p-4 ${tone}`}>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-label">
          {PROPOSAL_TITLE[proposal.type]}
        </p>
        {status === "applied" ? (
          <p className="flex items-center gap-1 text-xs font-medium text-accent">
            <CheckIcon width={14} height={14} /> {proposal.type === "replan" ? "Replanned" : "Saved"}
          </p>
        ) : status === "dismissed" ? (
          <p className="text-xs text-label">Dismissed</p>
        ) : null}
      </div>

      <ProposalBody proposal={proposal} lookups={lookups} />

      {status === "pending" ? (
        <div className="mt-4 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => act("apply")}
              disabled={busy !== null}
              className="min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity disabled:opacity-60"
            >
              {busy === "apply" ? "Saving…" : PROPOSAL_ACTION[proposal.type]}
            </button>
            <button
              type="button"
              onClick={onFix}
              disabled={busy !== null}
              className="min-h-11 rounded-xl border border-line px-4 text-sm font-medium text-ink disabled:opacity-60"
            >
              Fix something
            </button>
          </div>
          <button
            type="button"
            onClick={() => act("dismiss")}
            disabled={busy !== null}
            className="min-h-11 self-center px-3 text-xs text-label underline-offset-4 hover:underline disabled:opacity-60"
          >
            {busy === "dismiss" ? "Dismissing…" : "Dismiss"}
          </button>
          {error ? (
            <p role="alert" className="text-center text-sm text-warn">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
