import { handleStripeEvent, verifyStripeEvent } from "@/server/billing";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const payload = await req.text();
  try {
    const event = verifyStripeEvent(payload, req.headers.get("stripe-signature"));
    const result = await handleStripeEvent(event);
    return Response.json({ received: true, duplicate: result.duplicate });
  } catch {
    return Response.json({ error: "Invalid Stripe webhook." }, { status: 400 });
  }
}
