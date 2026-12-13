import { formatDate } from "@/domain/dates";
import { listInvoices } from "@/domain/ledger";
import { formatMoney } from "@/domain/money";
import { InvoiceForm } from "@/components/record-forms";
import { requireUser } from "@/server/auth";
import { loadUserLedger } from "@/server/repo";

export const dynamic = "force-dynamic";

export default async function InvoicesPage() {
  const user = await requireUser();
  const ledger = await loadUserLedger(user.id);
  const rows = listInvoices(ledger, user.id, "all").invoices;
  return (
    <main className="space-y-6">
      <h1 className="font-display text-4xl text-navy">Invoices</h1>
      <section className="panel p-5">
        <InvoiceForm />
      </section>
      <section className="panel overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-ink/50">
            <tr>
              <th className="px-4 py-3">Number</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Due</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="px-4 py-3">{row.number}</td>
                <td className="px-4 py-3">{row.customer_name}</td>
                <td className="px-4 py-3">{formatDate(row.due_on)}</td>
                <td className="px-4 py-3">{row.status}</td>
                <td className="px-4 py-3 text-right">{formatMoney(row.amount_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
