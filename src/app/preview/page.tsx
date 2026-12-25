import Link from "next/link";
import { CopilotPanel } from "@/components/copilot-panel";
import { ReminderPanel } from "@/components/reminder-panel";
import { whatsappSandboxInfo } from "@/server/twilio";
import { formatDate, todayIso } from "@/domain/dates";
import { getOverdueInvoices, listTransactions, materializeSample } from "@/domain/ledger";
import { formatMoney } from "@/domain/money";

export const dynamic = "force-dynamic";

export default function PreviewPage() {
  const asOf = todayIso();
  const ledger = materializeSample(asOf);
  const overdue = getOverdueInvoices(ledger, "demo_user", asOf);
  const recent = listTransactions(ledger, "demo_user", { limit: 5 }).transactions;
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/" className="text-sm text-ink/60">
            LedgerPilot
          </Link>
          <h1 className="font-display text-4xl text-navy">Northwind Studio sample books</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink/70">
            This preview is fictional sample data, not an account. Questions run in demo mode on the server and never call a paid model. Sign in to keep your own books.
          </p>
        </div>
        <Link href="/sign-up" className="btn-primary">
          Create an account
        </Link>
      </div>
      <section className="mt-8 grid gap-4 md:grid-cols-3">
        <Stat label="Overdue invoices" value={String(overdue.count)} />
        <Stat label="Overdue total" value={formatMoney(overdue.total_cents)} />
        <Stat label="As of" value={formatDate(asOf)} />
      </section>
      <section className="mt-6 panel overflow-hidden">
        <table className="w-full text-left text-sm">
          <caption className="px-4 py-3 text-left text-xs uppercase tracking-[0.16em] text-ink/50">Recent sample transactions</caption>
          <tbody>
            {recent.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="px-4 py-3">{formatDate(row.posted_on)}</td>
                <td className="px-4 py-3">{row.description}</td>
                <td className="px-4 py-3 text-right">{formatMoney(row.amount_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="mt-8">
        <ReminderPanel
          sandbox={whatsappSandboxInfo()}
          defaultBody={`LedgerPilot demo reminder: Northwind Studio has ${overdue.count} overdue invoice(s) totalling ${formatMoney(overdue.total_cents)}. This is sample data from the public preview.`}
        />
      </section>
      <section className="mt-8">
        <CopilotPanel endpoint="/api/preview/ask" canApprove={false} />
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
