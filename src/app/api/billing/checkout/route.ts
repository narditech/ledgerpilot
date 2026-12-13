import { requireUser } from "@/server/auth";
import { createCheckout, stripeConfigured } from "@/server/billing";
import { jsonError, publicOrigin, rejectCrossSite } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    if (!stripeConfigured()) return Response.json({ error: "Stripe test keys are not configured yet." }, { status: 503 });
    const user = await requireUser();
    const origin = publicOrigin(req);
    if (!origin) return Response.json({ error: "Missing origin." }, { status: 400 });
    const url = await createCheckout({ userId: user.id, email: user.email, origin });
    return Response.json({ url });
  } catch (error) {
    return jsonError(error);
  }
}
