import { requireUser } from "@/server/auth";
import { createPortal, stripeConfigured } from "@/server/billing";
import { jsonError, publicOrigin, rejectCrossSite } from "@/server/http";
import { sql } from "@/server/db";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    if (!stripeConfigured()) return Response.json({ error: "Stripe test keys are not configured yet." }, { status: 503 });
    const user = await requireUser();
    const origin = publicOrigin(req);
    if (!origin) return Response.json({ error: "Missing origin." }, { status: 400 });
    const rows = await sql<{ stripe_customer_id: string | null }>(
      "select stripe_customer_id from users where id = $1",
      [user.id],
    );
    const customerId = rows[0]?.stripe_customer_id;
    if (!customerId) return Response.json({ error: "Subscribe first, then the customer portal is available." }, { status: 400 });
    const url = await createPortal({ customerId, origin });
    return Response.json({ url });
  } catch (error) {
    return jsonError(error);
  }
}
