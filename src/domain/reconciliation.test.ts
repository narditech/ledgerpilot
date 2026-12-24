import { describe, expect, it } from "vitest";
import { applyReconciliation } from "./ledger";
import type { Ledger } from "./types";

const USER = "u1";

function ledgerWithTwoEqualInvoices(): Ledger {
  const invoice = {
    user_id: USER,
    customer_name: "Acme",
    issued_on: "2026-11-01",
    due_on: "2026-12-01",
    amount_cents: 50_000,
    status: "open" as const,
    paid_on: null,
  };
  return {
    categories: [],
    transactions: [
      {
        id: "pay",
        user_id: USER,
        posted_on: "2026-12-10",
        description: "Payment",
        amount_cents: 50_000,
        category_id: null,
        source: "manual",
      },
    ],
    invoices: [
      { ...invoice, id: "a", number: "INV-1" },
      { ...invoice, id: "b", number: "INV-2" },
    ],
    matches: [],
  };
}

const pay = (...invoiceIds: string[]) => invoiceIds.map((invoice_id) => ({ transaction_id: "pay", invoice_id }));

describe("applyReconciliation", () => {
  it("settles one invoice per payment in the same call", () => {
    const ledger = ledgerWithTwoEqualInvoices();
    expect(applyReconciliation(ledger, USER, pay("a", "b"))).toEqual({ confirmed: 1, skipped: ["b"] });
    expect(ledger.invoices.map((row) => row.status)).toEqual(["paid", "open"]);
  });

  it("does not let a stale proposal reuse a settled payment", () => {
    const ledger = ledgerWithTwoEqualInvoices();
    applyReconciliation(ledger, USER, pay("a"));
    expect(applyReconciliation(ledger, USER, pay("b"))).toEqual({ confirmed: 0, skipped: ["b"] });
    expect(ledger.invoices[1].status).toBe("open");
  });
});
