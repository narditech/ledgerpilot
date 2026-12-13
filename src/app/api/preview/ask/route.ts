import { askPreview } from "@/server/copilot";
import { jsonError, rateLimit, rejectCrossSite } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`preview:${ip}`, 10, 60_000)) {
    return Response.json({ error: "Too many preview questions. Try again in a minute." }, { status: 429 });
  }
  try {
    const body = (await req.json()) as { question?: string };
    const result = await askPreview(body.question ?? "");
    return Response.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
