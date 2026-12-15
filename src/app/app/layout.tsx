import Link from "next/link";
import { redirect } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { BillingActions } from "@/components/billing-actions";
import { clerkConfigured, requireUser } from "@/server/auth";
import { stripeConfigured } from "@/server/billing";
import { sql } from "@/server/db";
import { getAccount } from "@/server/repo";

export const dynamic = "force-dynamic";

const links = [
  ["Dashboard", "/app"],
  ["Transactions", "/app/transactions"],
  ["Invoices", "/app/invoices"],
  ["Copilot", "/app/copilot"],
  ["Billing", "/app/billing"],
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!clerkConfigured()) redirect("/?notice=auth");
  const user = await requireUser();
  const account = await getAccount(user.id);
  const customer = await sql<{ stripe_customer_id: string | null }>(
    "select stripe_customer_id from users where id = $1",
    [user.id],
  );
  return (
    <div className="min-h-screen md:grid md:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="bg-navy text-paper md:min-h-screen">
        <div className="flex items-center justify-between px-5 py-5 md:block">
          <Link href="/" className="font-display text-2xl text-lime">
            LedgerPilot
          </Link>
          <div className="md:mt-4">
            <UserButton />
          </div>
        </div>
        <nav className="flex gap-2 overflow-auto px-3 pb-4 md:block md:space-y-1">
          {links.map(([label, href]) => (
            <Link key={href} href={href} className="block rounded-full px-3 py-2 text-sm text-paper/80 hover:bg-white/10 hover:text-white">
              {label}
            </Link>
          ))}
        </nav>
        {account?.plan === "pro" ? (
          <div className="px-3 pb-4">
            <BillingActions
              stripeReady={stripeConfigured()}
              hasCustomer={Boolean(customer[0]?.stripe_customer_id)}
              plan="pro"
              appearance="on-navy"
            />
          </div>
        ) : null}
        {account ? (
          <p className="hidden px-5 pb-6 text-xs text-paper/60 md:block">
            {account.plan === "pro" ? "Pro" : "Free"} plan, {Math.max(0, account.limit - account.agent_runs_used)} Claude runs left today
          </p>
        ) : null}
      </aside>
      <div className="px-5 py-6 md:px-8">
        {account && account.sample_rows > 0 ? (
          <p className="mb-4 rounded-2xl bg-lime/50 px-4 py-3 text-sm">
            These sample books for Northwind Studio are here so you can try the copilot. Add your own transactions whenever you like.
          </p>
        ) : null}
        {children}
      </div>
    </div>
  );
}
