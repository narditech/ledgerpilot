import { clerkConfigured } from "@/server/auth";
import { stripeConfigured } from "@/server/billing";
import { resolveLlm } from "@/server/llm";

export const dynamic = "force-dynamic";

export function GET() {
  const llm = resolveLlm();
  return Response.json({
    ok: true,
    clerk: clerkConfigured(),
    stripe: stripeConfigured(),
    webhook: Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim()),
    llm: llm.mode,
    llm_label: llm.label,
    database: process.env.DATABASE_URL?.trim() ? "postgres" : "local",
  });
}
