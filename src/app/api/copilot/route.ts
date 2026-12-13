import { requireUser } from "@/server/auth";
import { askUser } from "@/server/copilot";
import { jsonError, rejectCrossSite } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    const user = await requireUser();
    const body = (await req.json()) as { question?: string };
    const result = await askUser(user.id, body.question ?? "");
    return Response.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
