import { requireUser } from "@/server/auth";
import { checkoutBlockForUser, checkoutFailureMessage, createCheckout, stripeConfigured } from "@/server/billing";
import { HttpError, jsonError, rejectCrossSite } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    if (!stripeConfigured()) return Response.json({ error: "Stripe test keys are not configured yet." }, { status: 503 });
    const user = await requireUser();
    const alreadyPro = await checkoutBlockForUser(user.id);
    if (alreadyPro) return Response.json({ error: alreadyPro }, { status: 409 });
    const url = await createCheckout({ userId: user.id, email: user.email });
    return Response.json({ url });
  } catch (error) {
    if (error instanceof HttpError) return jsonError(error);
    return Response.json({ error: checkoutFailureMessage(error) }, { status: 502 });
  }
}
