import { formatDate } from "@/domain/dates";
import { listTransactions } from "@/domain/ledger";
import { formatMoney } from "@/domain/money";
import { CsvImport, TransactionForm } from "@/components/record-forms";
import { requireUser } from "@/server/auth";
import { loadUserLedger } from "@/server/repo";

export const dynamic = "force-dynamic";

export default async function TransactionsPage() {
  const user = await requireUser();
  const ledger = await loadUserLedger(user.id);
  const rows = listTransactions(ledger, user.id, { limit: 100 }).transactions;
  return (
    <main className="space-y-6">
      <h1 className="font-display text-4xl text-navy">Transactions</h1>
      <section className="panel p-5">
        <h2 className="font-display text-2xl">Add one</h2>
        <div className="mt-4">
          <TransactionForm categories={ledger.categories.map((category) => ({ id: category.id, name: category.name }))} />
        </div>
      </section>
      <section className="panel p-5">
        <h2 className="font-display text-2xl">Import CSV</h2>
        <p className="mt-2 text-sm text-ink/60">Columns: date, description, amount. Category is optional. Expenses are negative.</p>
        <div className="mt-4">
          <CsvImport />
        </div>
      </section>
      <section className="panel overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-ink/50">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="px-4 py-3">{formatDate(row.posted_on)}</td>
                <td className="px-4 py-3">{row.description}</td>
                <td className="px-4 py-3">{row.category ?? "Uncategorized"}</td>
                <td className="px-4 py-3 text-right">{formatMoney(row.amount_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
