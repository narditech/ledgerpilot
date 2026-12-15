import { clientIp } from "@/server/client-ip";
import { requireUser } from "@/server/auth";
import { askUser } from "@/server/copilot";
import { IP_RATE_LIMIT, RATE_WINDOW_MS, USER_RATE_LIMIT } from "@/domain/usage";
import { jsonError, rejectCrossSite } from "@/server/http";
import { allowRate } from "@/server/repo";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    const user = await requireUser();
    const ip = clientIp(req.headers);
    const ipAllowed = await allowRate(`copilot-ip:${ip}`, IP_RATE_LIMIT, RATE_WINDOW_MS);
    const userAllowed = await allowRate(`copilot-user:${user.id}`, USER_RATE_LIMIT, RATE_WINDOW_MS);
    if (!ipAllowed || !userAllowed) {
      return Response.json({ error: "Too many copilot questions. Try again in a minute." }, { status: 429 });
    }
    const body = (await req.json()) as { question?: string };
    const result = await askUser(user.id, body.question ?? "");
    return Response.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
