"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function TransactionForm({ categories }: { categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        setError(null);
        const form = new FormData(event.currentTarget);
        const direction = String(form.get("direction"));
        const amount = String(form.get("amount") ?? "");
        const signed = direction === "expense" ? `-${amount.replace(/^-/, "")}` : amount.replace(/^-/, "");
        const response = await fetch("/api/transactions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            posted_on: form.get("posted_on"),
            description: form.get("description"),
            amount: signed,
            category_id: form.get("category_id"),
          }),
        });
        const data = (await response.json()) as { error?: string };
        setPending(false);
        if (!response.ok) {
          setError(data.error ?? "Could not save that transaction.");
          return;
        }
        event.currentTarget.reset();
        router.refresh();
      }}
    >
      <label className="text-sm">
        Date
        <input className="field mt-1" name="posted_on" type="date" required />
      </label>
      <label className="text-sm">
        Description
        <input className="field mt-1" name="description" required maxLength={200} />
      </label>
      <label className="text-sm">
        Amount in dollars
        <input className="field mt-1" name="amount" inputMode="decimal" placeholder="18.00" required />
      </label>
      <label className="text-sm">
        Direction
        <select className="field mt-1" name="direction" defaultValue="expense">
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </select>
      </label>
      <label className="text-sm md:col-span-2">
        Category
        <select className="field mt-1" name="category_id" defaultValue="">
          <option value="">Uncategorized</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="text-sm text-clay md:col-span-2">{error}</p> : null}
      <button className="btn-primary md:col-span-2" type="submit" disabled={pending}>
        {pending ? "Saving" : "Add transaction"}
      </button>
    </form>
  );
}

export function CsvImport() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        setNote(null);
        const form = new FormData(event.currentTarget);
        const file = form.get("file");
        const pasted = String(form.get("csv") ?? "");
        const csv = file instanceof File && file.size > 0 ? await file.text() : pasted;
        const response = await fetch("/api/transactions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ csv }),
        });
        const data = (await response.json()) as { error?: string; imported?: number };
        if (!response.ok) {
          setError(data.error ?? "Could not import that file.");
          return;
        }
        setNote(`Imported ${data.imported ?? 0} rows.`);
        event.currentTarget.reset();
        router.refresh();
      }}
    >
      <label className="block text-sm">
        CSV file
        <input className="mt-1 block w-full text-sm" name="file" type="file" accept=".csv,text/csv" />
      </label>
      <label className="block text-sm">
        Or paste rows
        <textarea className="field mt-1 min-h-28 font-mono" name="csv" placeholder={"date,description,amount,category\n2026-12-01,Figma,-15.00,Software"} />
      </label>
      {error ? <p className="text-sm text-clay">{error}</p> : null}
      {note ? <p className="text-sm text-moss">{note}</p> : null}
      <button className="btn-ghost" type="submit">
        Import CSV
      </button>
    </form>
  );
}

export function InvoiceForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        const form = new FormData(event.currentTarget);
        const response = await fetch("/api/invoices", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            number: form.get("number"),
            customer_name: form.get("customer_name"),
            issued_on: form.get("issued_on"),
            due_on: form.get("due_on"),
            amount: form.get("amount"),
            status: form.get("status"),
          }),
        });
        const data = (await response.json()) as { error?: string };
        if (!response.ok) {
          setError(data.error ?? "Could not save that invoice.");
          return;
        }
        event.currentTarget.reset();
        router.refresh();
      }}
    >
      <label className="text-sm">
        Number
        <input className="field mt-1" name="number" required placeholder="INV-1100" />
      </label>
      <label className="text-sm">
        Customer
        <input className="field mt-1" name="customer_name" required />
      </label>
      <label className="text-sm">
        Issued
        <input className="field mt-1" name="issued_on" type="date" required />
      </label>
      <label className="text-sm">
        Due
        <input className="field mt-1" name="due_on" type="date" required />
      </label>
      <label className="text-sm">
        Amount in dollars
        <input className="field mt-1" name="amount" inputMode="decimal" required placeholder="1200.00" />
      </label>
      <label className="text-sm">
        Status
        <select className="field mt-1" name="status" defaultValue="open">
          <option value="open">Open</option>
          <option value="draft">Draft</option>
          <option value="paid">Paid</option>
          <option value="void">Void</option>
        </select>
      </label>
      {error ? <p className="text-sm text-clay md:col-span-2">{error}</p> : null}
      <button className="btn-primary md:col-span-2" type="submit">
        Add invoice
      </button>
    </form>
  );
}
