import type { ApplyProposalResponse } from "@/domain/api";
import { getDb } from "@/db/client";
import { addMessage, buildCoachContext, getMessage, transitionProposal } from "@/db/repo";
import { followUpAfterApply } from "@/lib/ai";
import { applyProposal } from "@/lib/proposals/apply";
import { handle, HttpError, todayFor } from "../../../_lib/http";

export const maxDuration = 120;

export async function POST(_req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  return handle(async () => {
    const { messageId } = await params;
    const db = await getDb();
    const message = await getMessage(db, messageId);
    if (!message) throw new HttpError(404, "Message not found.");
    const proposal = message.proposal;
    if (!proposal) throw new HttpError(400, "That message has nothing to apply.");

    // Claim it first so a double tap can't apply twice.
    const claimed = await transitionProposal(db, messageId, "pending", "applied");
    if (!claimed) throw new HttpError(409, `This change was already ${message.proposalStatus}.`);

    const today = await todayFor(db);
    let effects: string[];
    try {
      ({ effects } = await applyProposal(db, proposal, today));
    } catch (e) {
      await transitionProposal(db, messageId, "applied", "pending");
      throw e;
    }

    // The write landed; a coach hiccup here only costs the friendly wording.
    let text = "";
    try {
      const context = await buildCoachContext(db, today);
      text = (await followUpAfterApply({ proposal, effects, context })).trim();
    } catch (e) {
      console.error("followUpAfterApply failed", e);
    }
    if (!text) text = `Saved. ${effects.join(". ")}.`;
    const followUp = await addMessage(db, { role: "assistant", text, proposal: null });

    return Response.json({ message: claimed, followUp } satisfies ApplyProposalResponse);
  });
}
