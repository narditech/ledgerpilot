import Stripe from "stripe";
import type { Plan } from "../domain/types";
import { recordStripeEvent, saveSetting, setPlan, setPlanByCustomer, setting } from "./repo";

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function planForStatus(status: string): Plan {
  return status === "active" || status === "trialing" ? "pro" : "free";
}

function client(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("Stripe is not configured");
  return new Stripe(key);
}

export async function proPriceId(stripe: Stripe): Promise<string> {
  const fromEnv = process.env.STRIPE_PRICE_ID?.trim();
  if (fromEnv) return fromEnv;
  const existing = await setting("stripe_pro_price_id");
  if (existing) return existing;
  const product = await stripe.products.create({ name: "LedgerPilot Pro" });
  const price = await stripe.prices.create({
    product: product.id,
    unit_amount: 1900,
    currency: "usd",
    recurring: { interval: "month" },
  });
  await saveSetting("stripe_pro_price_id", price.id);
  return price.id;
}

export async function createCheckout(input: { userId: string; email: string | null; origin: string }): Promise<string> {
  const stripe = client();
  const price = await proPriceId(stripe);
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price, quantity: 1 }],
    success_url: `${input.origin}/app/billing?status=success`,
    cancel_url: `${input.origin}/app/billing?status=cancel`,
    client_reference_id: input.userId,
    customer_email: input.email ?? undefined,
    metadata: { user_id: input.userId },
    subscription_data: { metadata: { user_id: input.userId } },
  });
  if (!session.url) throw new Error("Stripe did not return a checkout URL");
  return session.url;
}

export async function createPortal(input: { customerId: string; origin: string }): Promise<string> {
  const stripe = client();
  let configuration = await setting("stripe_portal_configuration_id");
  if (!configuration) {
    const created = await stripe.billingPortal.configurations.create({
      business_profile: { headline: "LedgerPilot billing" },
      features: {
        subscription_cancel: { enabled: true, mode: "at_period_end" },
        payment_method_update: { enabled: true },
        invoice_history: { enabled: true },
      },
    });
    configuration = created.id;
    await saveSetting("stripe_portal_configuration_id", configuration);
  }
  const session = await stripe.billingPortal.sessions.create({
    customer: input.customerId,
    return_url: `${input.origin}/app/billing`,
    configuration,
  });
  return session.url;
}

export async function handleStripeEvent(event: {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}): Promise<{ duplicate: boolean }> {
  const fresh = await recordStripeEvent(event.id, event.type);
  if (!fresh) return { duplicate: true };
  await applyStripeObject(event);
  return { duplicate: false };
}

async function applyStripeObject(event: {
  type: string;
  data: { object: Record<string, unknown> };
}): Promise<void> {
  const object = event.data.object;
  if (event.type === "checkout.session.completed") {
    const userId = String(object.client_reference_id || (object.metadata as { user_id?: string } | undefined)?.user_id || "");
    if (userId) {
      await setPlan(
        userId,
        "pro",
        object.customer ? String(object.customer) : null,
        object.subscription ? String(object.subscription) : null,
      );
    }
  }
  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const plan = event.type === "customer.subscription.deleted" ? "free" : planForStatus(String(object.status ?? ""));
    const customerId = object.customer ? String(object.customer) : "";
    if (customerId) await setPlanByCustomer(customerId, plan, object.id ? String(object.id) : null);
  }
}

export function verifyStripeEvent(payload: string, signature: string | null): { id: string; type: string; data: { object: Record<string, unknown> } } {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret || !signature) {
    throw new Error("Stripe webhook secret is not configured");
  }
  const stripe = client();
  const event = stripe.webhooks.constructEvent(payload, signature, secret);
  return {
    id: event.id,
    type: event.type,
    data: { object: event.data.object as unknown as Record<string, unknown> },
  };
}
