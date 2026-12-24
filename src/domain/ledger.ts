import answerSchema from "../../shared/answer-schema.json";
import sampleLedger from "../../shared/sample-ledger.json";
import contract from "../../shared/tool-contract.json";
import vendorRules from "../../shared/vendor-rules.json";
import { daysBetween, isIsoDate, sampleDayDelta, shiftIso } from "./dates";
import { validateSchema } from "./schema";
import type { Answer, Invoice, Ledger, Transaction } from "./types";

type ToolDef = (typeof contract.tools)[number];

export function toolContract(): ToolDef[] {
  return contract.tools;
}

export function toolByName(name: string): ToolDef | undefined {
  return contract.tools.find((tool) => tool.name === name);
}

export function cloneLedger(ledger: Ledger): Ledger {
  return structuredClone(ledger);
}

export function ledgerFingerprint(ledger: Ledger): string {
  return JSON.stringify(ledger);
}

export function loadSampleLedger(): Ledger {
  return cloneLedger(sampleLedger as Ledger);
}

export function materializeSample(asOf: string): Ledger {
  const ledger = loadSampleLedger();
  const delta = sampleDayDelta(asOf);
  if (delta === 0) return ledger;
  for (const row of ledger.transactions) row.posted_on = shiftIso(row.posted_on, delta);
  for (const row of ledger.invoices) {
    row.issued_on = shiftIso(row.issued_on, delta);
    row.due_on = shiftIso(row.due_on, delta);
    if (row.paid_on) row.paid_on = shiftIso(row.paid_on, delta);
  }
  return ledger;
}

export function emptyAnswer(answer: string, refused = false, reason: string | null = null): Answer {
  return {
    answer,
    highlights: [],
    proposed_actions: [],
    refused,
    refusal_reason: reason,
  };
}

export function parseAnswer(raw: string): { ok: true; answer: Answer } | { ok: false; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Final output was not JSON." };
  }
  const error = validateSchema(answerSchema, value);
  if (error) return { ok: false, error };
  return { ok: true, answer: value as Answer };
}

const FORBIDDEN = new Set(["user_id", "userid", "owner_id", "ownerid", "tenant_id", "tenantid"]);

export function forbiddenArgKey(args: Record<string, unknown>): string | null {
  for (const key of Object.keys(args)) {
    if (FORBIDDEN.has(key.toLowerCase())) return key;
  }
  return null;
}

function categoryName(ledger: Ledger, categoryId: string | null): string | null {
  if (!categoryId) return null;
  return ledger.categories.find((category) => category.id === categoryId)?.name ?? null;
}

function viewTransaction(ledger: Ledger, row: Transaction) {
  return {
    id: row.id,
    posted_on: row.posted_on,
    description: row.description,
    amount_cents: row.amount_cents,
    category: categoryName(ledger, row.category_id),
  };
}

export function listTransactions(
  ledger: Ledger,
  userId: string,
  args: { date_from?: string; date_to?: string; limit?: number },
) {
  const limit = args.limit ?? 20;
  const rows = ledger.transactions
    .filter((row) => row.user_id === userId)
    .filter((row) => !args.date_from || row.posted_on >= args.date_from)
    .filter((row) => !args.date_to || row.posted_on <= args.date_to)
    .sort((a, b) => b.posted_on.localeCompare(a.posted_on) || b.id.localeCompare(a.id))
    .slice(0, limit)
    .map((row) => viewTransaction(ledger, row));
  return { transactions: rows };
}

export function searchTransactions(
  ledger: Ledger,
  userId: string,
  args: {
    query?: string;
    date_from?: string;
    date_to?: string;
    category?: string;
    direction?: "income" | "expense" | "all";
    limit?: number;
  },
) {
  const query = args.query?.trim().toLowerCase() ?? "";
  const limit = args.limit ?? 50;
  const rows = ledger.transactions
    .filter((row) => row.user_id === userId)
    .filter((row) => !query || row.description.toLowerCase().includes(query))
    .filter((row) => !args.date_from || row.posted_on >= args.date_from)
    .filter((row) => !args.date_to || row.posted_on <= args.date_to)
    .filter((row) => {
      if (!args.category) return true;
      if (args.category.toLowerCase() === "uncategorized") return row.category_id === null;
      return categoryName(ledger, row.category_id)?.toLowerCase() === args.category.toLowerCase();
    })
    .filter((row) => {
      if (!args.direction || args.direction === "all") return true;
      return args.direction === "expense" ? row.amount_cents < 0 : row.amount_cents > 0;
    })
    .sort((a, b) => a.posted_on.localeCompare(b.posted_on) || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((row) => viewTransaction(ledger, row));
  return { transactions: rows };
}

export function getOverdueInvoices(ledger: Ledger, userId: string, asOf: string) {
  const invoices = ledger.invoices
    .filter((row) => row.user_id === userId && row.status === "open" && row.due_on < asOf)
    .sort((a, b) => a.due_on.localeCompare(b.due_on))
    .map((row) => ({
      id: row.id,
      number: row.number,
      customer_name: row.customer_name,
      due_on: row.due_on,
      amount_cents: row.amount_cents,
      days_overdue: daysBetween(row.due_on, asOf),
    }));
  return {
    as_of: asOf,
    count: invoices.length,
    total_cents: invoices.reduce((sum, row) => sum + row.amount_cents, 0),
    invoices,
  };
}

export function listInvoices(ledger: Ledger, userId: string, status?: string) {
  const invoices = ledger.invoices
    .filter((row) => row.user_id === userId)
    .filter((row) => !status || status === "all" || row.status === status)
    .sort((a, b) => a.due_on.localeCompare(b.due_on))
    .map((row: Invoice) => ({
      id: row.id,
      number: row.number,
      customer_name: row.customer_name,
      issued_on: row.issued_on,
      due_on: row.due_on,
      amount_cents: row.amount_cents,
      status: row.status,
      paid_on: row.paid_on,
    }));
  return { invoices };
}

export function getSummary(ledger: Ledger, userId: string, dateFrom: string, dateTo: string) {
  const rows = ledger.transactions.filter(
    (row) => row.user_id === userId && row.posted_on >= dateFrom && row.posted_on <= dateTo,
  );
  const moneyIn = rows.filter((row) => row.amount_cents > 0).reduce((sum, row) => sum + row.amount_cents, 0);
  const moneyOut = rows.filter((row) => row.amount_cents < 0).reduce((sum, row) => sum + Math.abs(row.amount_cents), 0);
  const buckets = new Map<string, number>();
  for (const row of rows) {
    const name = categoryName(ledger, row.category_id) ?? "Uncategorized";
    buckets.set(name, (buckets.get(name) ?? 0) + row.amount_cents);
  }
  return {
    date_from: dateFrom,
    date_to: dateTo,
    money_in_cents: moneyIn,
    money_out_cents: moneyOut,
    net_cents: moneyIn - moneyOut,
    by_category: [...buckets.entries()]
      .map(([category, total_cents]) => ({ category, total_cents }))
      .sort((a, b) => Math.abs(b.total_cents) - Math.abs(a.total_cents)),
  };
}

export function suggestCategories(ledger: Ledger, userId: string, dateFrom: string, dateTo: string) {
  const rules = vendorRules as { match: string[]; category: string }[];
  const suggestions = ledger.transactions
    .filter(
      (row) =>
        row.user_id === userId &&
        row.amount_cents < 0 &&
        row.category_id === null &&
        row.posted_on >= dateFrom &&
        row.posted_on <= dateTo,
    )
    .sort((a, b) => a.posted_on.localeCompare(b.posted_on))
    .map((row) => {
      const description = row.description.toLowerCase();
      const rule = rules.find((item) => item.match.some((needle) => description.includes(needle)));
      return {
        transaction_id: row.id,
        description: row.description,
        amount_cents: row.amount_cents,
        suggested_category: rule?.category ?? null,
        reason: rule ? `Vendor rule matched ${rule.category}` : "No vendor rule matched",
      };
    });
  return { suggestions };
}

function customerHit(description: string, customer: string): boolean {
  const token = customer.toLowerCase().split(/[\s&]+/).find((part) => part.length >= 4) ?? "";
  return token.length >= 4 && description.toLowerCase().includes(token);
}

export function proposeReconciliation(ledger: Ledger, userId: string) {
  const confirmed = new Set(
    ledger.matches.filter((match) => match.user_id === userId && match.status === "confirmed").map((match) => match.transaction_id),
  );
  const open = ledger.invoices.filter((row) => row.user_id === userId && row.status === "open");
  const income = ledger.transactions.filter((row) => row.user_id === userId && row.amount_cents > 0 && !confirmed.has(row.id));
  const candidates = [];
  for (const invoice of open) {
    for (const transaction of income) {
      if (transaction.amount_cents !== invoice.amount_cents) continue;
      const numberHit = transaction.description.toLowerCase().includes(invoice.number.toLowerCase());
      const nameHit = customerHit(transaction.description, invoice.customer_name);
      let confidence = 0.6;
      let reason = "Amount matches an open invoice";
      if (numberHit || nameHit) {
        confidence = 0.97;
        reason = numberHit ? "Amount and invoice number match" : "Amount and customer name match";
      } else if (Math.abs(daysBetween(invoice.due_on, transaction.posted_on)) <= 45) {
        confidence = 0.8;
        reason = "Amount matches and the date is near the due date";
      }
      candidates.push({
        transaction_id: transaction.id,
        invoice_id: invoice.id,
        invoice_number: invoice.number,
        customer_name: invoice.customer_name,
        amount_cents: invoice.amount_cents,
        confidence,
        reason,
      });
    }
  }
  candidates.sort((a, b) => b.confidence - a.confidence || a.invoice_number.localeCompare(b.invoice_number));
  const usedTx = new Set<string>();
  const usedInv = new Set<string>();
  const matches = [];
  for (const candidate of candidates) {
    if (candidate.confidence < 0.75) continue;
    if (usedTx.has(candidate.transaction_id) || usedInv.has(candidate.invoice_id)) continue;
    usedTx.add(candidate.transaction_id);
    usedInv.add(candidate.invoice_id);
    matches.push(candidate);
  }
  return { matches };
}

export function categorizeTransactions(
  ledger: Ledger,
  userId: string,
  assignments: { transaction_id: string; category: string }[],
) {
  let updated = 0;
  const missing: string[] = [];
  for (const assignment of assignments) {
    const transaction = ledger.transactions.find((row) => row.id === assignment.transaction_id && row.user_id === userId);
    const category = ledger.categories.find(
      (row) => row.user_id === userId && row.name.toLowerCase() === assignment.category.toLowerCase(),
    );
    if (!transaction || !category) {
      missing.push(assignment.transaction_id);
      continue;
    }
    transaction.category_id = category.id;
    updated += 1;
  }
  return { updated, missing };
}

export function applyReconciliation(
  ledger: Ledger,
  userId: string,
  matches: { transaction_id: string; invoice_id: string }[],
) {
  let confirmed = 0;
  const skipped: string[] = [];
  // A payment settles one invoice. Proposals can go stale or repeat a transaction, so check here too.
  const settled = new Set(
    ledger.matches.filter((row) => row.user_id === userId && row.status === "confirmed").map((row) => row.transaction_id),
  );
  for (const match of matches) {
    const transaction = ledger.transactions.find((row) => row.id === match.transaction_id && row.user_id === userId);
    const invoice = ledger.invoices.find((row) => row.id === match.invoice_id && row.user_id === userId);
    if (
      !transaction ||
      !invoice ||
      settled.has(transaction.id) ||
      invoice.status !== "open" ||
      transaction.amount_cents !== invoice.amount_cents
    ) {
      skipped.push(match.invoice_id);
      continue;
    }
    settled.add(transaction.id);
    invoice.status = "paid";
    invoice.paid_on = transaction.posted_on;
    ledger.matches.push({
      id: `match_${transaction.id}_${invoice.id}`,
      user_id: userId,
      transaction_id: transaction.id,
      invoice_id: invoice.id,
      status: "confirmed",
      confidence: 1,
    });
    confirmed += 1;
  }
  return { confirmed, skipped };
}

export function dispatchTool(ledger: Ledger, userId: string, name: string, args: Record<string, unknown>): unknown {
  switch (name) {
    case "list_transactions":
      return listTransactions(ledger, userId, args as { date_from?: string; date_to?: string; limit?: number });
    case "search_transactions":
      return searchTransactions(ledger, userId, args as never);
    case "get_overdue_invoices":
      return getOverdueInvoices(ledger, userId, String(args.as_of ?? ""));
    case "list_invoices":
      return listInvoices(ledger, userId, typeof args.status === "string" ? args.status : "all");
    case "get_summary":
      return getSummary(ledger, userId, String(args.date_from), String(args.date_to));
    case "suggest_categories":
      return suggestCategories(ledger, userId, String(args.date_from), String(args.date_to));
    case "propose_reconciliation":
      return proposeReconciliation(ledger, userId);
    case "categorize_transactions":
      return categorizeTransactions(
        ledger,
        userId,
        (args.assignments as { transaction_id: string; category: string }[]) ?? [],
      );
    case "apply_reconciliation":
      return applyReconciliation(
        ledger,
        userId,
        (args.matches as { transaction_id: string; invoice_id: string }[]) ?? [],
      );
    default:
      return { error: `Unknown tool ${name}` };
  }
}

export function assertIso(value: unknown, label: string): string | null {
  if (typeof value !== "string" || !isIsoDate(value)) return `${label} must be YYYY-MM-DD`;
  return null;
}
