import { BillingActions } from "@/components/billing-actions";
import { requireUser } from "@/server/auth";
import { stripeConfigured } from "@/server/billing";
import { getAccount } from "@/server/repo";
import { sql } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const account = await getAccount(user.id);
  const rows = await sql<{ stripe_customer_id: string | null }>("select stripe_customer_id from users where id = $1", [user.id]);
  return (
    <main className="max-w-2xl space-y-6">
      <h1 className="font-display text-4xl text-navy">Billing</h1>
      <p className="text-sm leading-relaxed text-ink/70">
        You are on the {account?.plan === "pro" ? "Pro" : "Free"} plan
        {account ? ` with ${Math.max(0, account.limit - account.agent_runs_used)} of ${account.limit} Claude runs left today.` : "."} Pro is $19 a month and raises the daily cap from 10 to 50.
      </p>
      {params.status === "success" ? <p className="rounded-2xl bg-lime/60 px-4 py-3 text-sm">Checkout returned. The plan updates when Stripe sends the signed webhook.</p> : null}
      {params.status === "cancel" ? <p className="text-sm text-ink/60">Checkout was cancelled. No charge was made.</p> : null}
      <section className="panel space-y-4 p-5">
        <h2 className="font-display text-2xl">Stripe test mode</h2>
        <p className="text-sm leading-relaxed">
          Use card 4242 4242 4242 4242, any future expiry, any CVC, and any ZIP. This is not a live charge.
        </p>
        <BillingActions
          stripeReady={stripeConfigured()}
          hasCustomer={Boolean(rows[0]?.stripe_customer_id)}
          plan={account?.plan === "pro" ? "pro" : "free"}
        />
      </section>
    </main>
  );
}
