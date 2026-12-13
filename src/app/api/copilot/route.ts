import { requireUser } from "@/server/auth";
import { askUser } from "@/server/copilot";
import { IP_RATE_LIMIT, RATE_WINDOW_MS, USER_RATE_LIMIT } from "@/domain/usage";
import { jsonError, rateLimit, rejectCrossSite } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    const user = await requireUser();
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!rateLimit(`copilot-ip:${ip}`, IP_RATE_LIMIT, RATE_WINDOW_MS) || !rateLimit(`copilot-user:${user.id}`, USER_RATE_LIMIT, RATE_WINDOW_MS)) {
      return Response.json({ error: "Too many copilot questions. Try again in a minute." }, { status: 429 });
    }
    const body = (await req.json()) as { question?: string };
    const result = await askUser(user.id, body.question ?? "");
    return Response.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
