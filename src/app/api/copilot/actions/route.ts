import { requireUser } from "@/server/auth";
import { jsonError, rejectCrossSite } from "@/server/http";
import { decideAction } from "@/server/repo";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    const user = await requireUser();
    const body = (await req.json()) as { id?: string; decision?: string };
    if (!body.id || (body.decision !== "approved" && body.decision !== "rejected")) {
      return Response.json({ error: "Choose approve or reject." }, { status: 400 });
    }
    const result = await decideAction(user.id, body.id, body.decision);
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
    return Response.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
