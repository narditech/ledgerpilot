import Stripe from "stripe";
import { stripeBillingUrls } from "./public-host";
import type { Plan } from "../domain/types";
import { sql, withTransaction, type Query } from "./db";
import { deleteSetting, recordStripeEvent, saveSetting, setPlan, setPlanByCustomer, setting } from "./repo";

export const ALREADY_PRO_ERROR = "You already have an active Pro subscription. Manage it from Billing.";

export async function checkoutBlockForUser(userId: string): Promise<string | null> {
  const rows = await sql<{ plan: string }>("select plan from users where id = $1", [userId]);
  if (rows[0]?.plan === "pro") return ALREADY_PRO_ERROR;
  return null;
}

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

const PRO_PRODUCT_KEY = "ledgerpilot";
const PRO_AMOUNT = 1900;

export async function proPriceId(stripe: Stripe): Promise<string> {
  const fromEnv = process.env.STRIPE_PRICE_ID?.trim();
  if (fromEnv) return fromEnv;
  const saved = await setting("stripe_pro_price_id");
  if (saved) {
    try {
      const price = await stripe.prices.retrieve(saved);
      if (price.active && price.unit_amount === PRO_AMOUNT && price.currency === "usd") return price.id;
    } catch (error) {
      if (!isMissingResource(error)) throw error;
    }
  }
  return createProPrice(stripe);
}

async function createProPrice(stripe: Stripe): Promise<string> {
  const listed = await stripe.products.list({ active: true, limit: 100 });
  let product = listed.data.find((item) => item.metadata?.[PRO_PRODUCT_KEY] === "pro");
  if (!product) {
    product = await stripe.products.create(
      { name: "LedgerPilot Pro", metadata: { [PRO_PRODUCT_KEY]: "pro" } },
      { idempotencyKey: "ledgerpilot-pro-product" },
    );
  }
  const prices = await stripe.prices.list({ product: product.id, active: true, limit: 20 });
  const match = prices.data.find(
    (item) => item.unit_amount === PRO_AMOUNT && item.currency === "usd" && item.recurring?.interval === "month",
  );
  const price =
    match ??
    (await stripe.prices.create(
      {
        product: product.id,
        unit_amount: PRO_AMOUNT,
        currency: "usd",
        recurring: { interval: "month" },
      },
      { idempotencyKey: "ledgerpilot-pro-price-1900-month" },
    ));
  await saveSetting("stripe_pro_price_id", price.id);
  return price.id;
}

export async function createCheckout(input: { userId: string; email: string | null }): Promise<string> {
  const stripe = client();
  const { successUrl, cancelUrl } = stripeBillingUrls();
  const open = (price: string) =>
    stripe.checkout.sessions.create({
      mode: "subscription",
      ui_mode: "hosted_page",
      line_items: [{ price, quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      client_reference_id: input.userId.slice(0, 200),
      customer_email: input.email || undefined,
      metadata: { user_id: input.userId },
      subscription_data: { metadata: { user_id: input.userId } },
    });
  let price = await proPriceId(stripe);
  try {
    const session = await open(price);
    if (!session.url) throw new Error("Stripe did not return a checkout URL");
    return session.url;
  } catch (error) {
    if (!isMissingResource(error)) throw error;
    await deleteSetting("stripe_pro_price_id");
    price = await createProPrice(stripe);
    const session = await open(price);
    if (!session.url) throw new Error("Stripe did not return a checkout URL");
    return session.url;
  }
}

export function checkoutFailureMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "";
  const safe = raw.replace(/sk_(test|live)_[A-Za-z0-9]+/g, "[redacted]").replace(/whsec_[A-Za-z0-9]+/g, "[redacted]").slice(0, 160);
  if (error instanceof Stripe.errors.StripeAuthenticationError) {
    return "Stripe rejected the test secret key. In App Secrets, set STRIPE_SECRET_KEY to the sk_test key from the Stripe dashboard, in test mode.";
  }
  if (error instanceof Stripe.errors.StripePermissionError) {
    return "This Stripe key cannot create a subscription price. Use the account's full test secret key, not a restricted key.";
  }
  if (/billing/i.test(safe)) {
    return "Stripe Billing is not turned on for this test account. Enable Billing in the Stripe dashboard, then try Pro again.";
  }
  if (safe) return `Stripe could not start checkout. ${safe}`;
  return "Stripe could not start checkout. Try again in a moment.";
}

function isMissingResource(error: unknown): boolean {
  return error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing";
}

export async function createPortal(input: { customerId: string }): Promise<string> {
  const stripe = client();
  const { portalReturnUrl } = stripeBillingUrls();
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
    return_url: portalReturnUrl,
    configuration,
  });
  return session.url;
}

export async function handleStripeEvent(event: {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}): Promise<{ duplicate: boolean }> {
  // Same transaction: if the plan change fails, the event id is not kept and Stripe's retry applies it.
  return withTransaction(async (query) => {
    const fresh = await recordStripeEvent(event.id, event.type, query);
    if (!fresh) return { duplicate: true };
    await applyStripeObject(event, query);
    return { duplicate: false };
  });
}

async function applyStripeObject(
  event: { type: string; data: { object: Record<string, unknown> } },
  query: Query,
): Promise<void> {
  const object = event.data.object;
  if (event.type === "checkout.session.completed") {
    const userId = String(object.client_reference_id || (object.metadata as { user_id?: string } | undefined)?.user_id || "");
    if (userId) {
      await setPlan(
        userId,
        "pro",
        object.customer ? String(object.customer) : null,
        object.subscription ? String(object.subscription) : null,
        query,
      );
    }
  }
  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const plan = event.type === "customer.subscription.deleted" ? "free" : planForStatus(String(object.status ?? ""));
    const customerId = object.customer ? String(object.customer) : "";
    if (customerId) await setPlanByCustomer(customerId, plan, object.id ? String(object.id) : null, query);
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
