import type { DismissProposalResponse } from "@/domain/api";
import { getDb } from "@/db/client";
import { getMessage, transitionProposal } from "@/db/repo";
import { handle, HttpError } from "../../../_lib/http";

export async function POST(_req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  return handle(async () => {
    const { messageId } = await params;
    const db = await getDb();
    const message = await getMessage(db, messageId);
    if (!message) throw new HttpError(404, "Message not found.");
    if (!message.proposal) throw new HttpError(400, "That message has nothing to dismiss.");
    const dismissed = await transitionProposal(db, messageId, "pending", "dismissed");
    if (!dismissed) throw new HttpError(409, `This change was already ${message.proposalStatus}.`);
    return Response.json({ message: dismissed } satisfies DismissProposalResponse);
  });
}
