import Link from "next/link";
import { BillingActions } from "@/components/billing-actions";
import { monthRange, todayIso, formatDate } from "@/domain/dates";
import { getOverdueInvoices, getSummary, listTransactions } from "@/domain/ledger";
import { formatMoney } from "@/domain/money";
import { requireUser } from "@/server/auth";
import { stripeConfigured } from "@/server/billing";
import { sql } from "@/server/db";
import { loadUserLedger } from "@/server/repo";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const asOf = todayIso();
  const customer = await sql<{ stripe_customer_id: string | null; plan: string }>(
    "select stripe_customer_id, plan from users where id = $1",
    [user.id],
  );
  const ledger = await loadUserLedger(user.id);
  const range = monthRange(asOf, "this");
  const summary = getSummary(ledger, user.id, range.date_from, asOf);
  const overdue = getOverdueInvoices(ledger, user.id, asOf);
  const recent = listTransactions(ledger, user.id, { limit: 6 }).transactions;
  const uncategorized = ledger.transactions.filter((row) => row.user_id === user.id && row.amount_cents < 0 && !row.category_id).length;
  return (
    <main>
      <h1 className="font-display text-4xl text-navy">Dashboard</h1>
      <p className="mt-2 text-sm text-ink/60">As of {formatDate(asOf)}. This month so far.</p>
      {customer[0]?.plan === "pro" ? (
        <div className="mt-4">
          <BillingActions
            stripeReady={stripeConfigured()}
            hasCustomer={Boolean(customer[0]?.stripe_customer_id)}
            plan="pro"
          />
        </div>
      ) : null}
      <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Money in" value={formatMoney(summary.money_in_cents)} />
        <Stat label="Money out" value={formatMoney(summary.money_out_cents)} />
        <Stat label="Overdue invoices" value={String(overdue.count)} />
        <Stat label="Uncategorized expenses" value={String(uncategorized)} />
      </section>
      <section className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="panel p-5">
          <h2 className="font-display text-2xl">Overdue</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {overdue.invoices.length === 0 ? <li>Nothing is overdue.</li> : null}
            {overdue.invoices.map((invoice) => (
              <li key={invoice.id} className="flex justify-between gap-3">
                <span>
                  {invoice.number} {invoice.customer_name}
                </span>
                <span>{formatMoney(invoice.amount_cents)}</span>
              </li>
            ))}
          </ul>
          <Link href="/app/copilot" className="btn-ghost mt-4">
            Ask which invoices are overdue
          </Link>
        </div>
        <div className="panel p-5">
          <h2 className="font-display text-2xl">Recent transactions</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {recent.map((row) => (
              <li key={row.id} className="flex justify-between gap-3">
                <span>
                  {formatDate(row.posted_on)} {row.description}
                </span>
                <span>{formatMoney(row.amount_cents)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="panel p-4">
      <p className="text-xs uppercase tracking-[0.16em] text-ink/50">{label}</p>
      <p className="mt-2 font-display text-3xl text-navy">{value}</p>
    </div>
  );
}
