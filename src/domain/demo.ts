import { formatDate, monthName } from "./dates";
import { emptyAnswer } from "./ledger";
import { formatMoney } from "./money";
import { screenQuestion } from "./screen";
import type { Answer, Model, ProposedAction } from "./types";

type Overdue = {
  as_of: string;
  count: number;
  total_cents: number;
  invoices: { number: string; customer_name: string; due_on: string; amount_cents: number }[];
};

type Suggestion = {
  transaction_id: string;
  description: string;
  suggested_category: string | null;
};

type ReconcileMatch = {
  transaction_id: string;
  invoice_id: string;
  invoice_number: string;
  amount_cents: number;
  confidence: number;
};

type Summary = {
  date_from: string;
  date_to: string;
  money_in_cents: number;
  money_out_cents: number;
  net_cents: number;
};

type Txn = { posted_on: string; description: string; amount_cents: number; category: string | null };

export function createDemoModel(asOf: string): Model {
  return {
    async next(ctx) {
      const screened = screenQuestion(ctx.question, asOf);
      if (!screened.ok) {
        return { type: "refuse", code: screened.code, reason: screened.reason };
      }
      const intent = screened.intent;

      if (intent.type === "categorize") {
        const searched = ctx.observations.some((item) => item.name === "search_transactions");
        const suggested = ctx.observations.find((item) => item.name === "suggest_categories");
        if (!searched) {
          return {
            type: "tool",
            name: "search_transactions",
            arguments: {
              date_from: intent.date_from,
              date_to: intent.date_to,
              category: "uncategorized",
              direction: "expense",
              limit: 100,
            },
          };
        }
        if (!suggested) {
          return {
            type: "tool",
            name: "suggest_categories",
            arguments: { date_from: intent.date_from, date_to: intent.date_to },
          };
        }
        return { type: "final", raw: JSON.stringify(composeCategorize(suggested.result as { suggestions: Suggestion[] }, intent)) };
      }

      if (ctx.observations.length === 0) {
        if (intent.type === "overdue") {
          return { type: "tool", name: "get_overdue_invoices", arguments: { as_of: asOf } };
        }
        if (intent.type === "reconcile") {
          return { type: "tool", name: "propose_reconciliation", arguments: { as_of: asOf } };
        }
        if (intent.type === "summary") {
          return {
            type: "tool",
            name: "get_summary",
            arguments: { date_from: intent.date_from, date_to: intent.date_to },
          };
        }
        if (intent.type === "search") {
          return { type: "tool", name: "search_transactions", arguments: { query: intent.query, limit: 20 } };
        }
        if (intent.type === "invoices") {
          return { type: "tool", name: "list_invoices", arguments: { status: intent.status } };
        }
        return { type: "tool", name: "list_transactions", arguments: { limit: 10 } };
      }

      const result = ctx.observations[0]?.result;
      if (intent.type === "overdue") return { type: "final", raw: JSON.stringify(composeOverdue(result as Overdue)) };
      if (intent.type === "reconcile") {
        return { type: "final", raw: JSON.stringify(composeReconcile(result as { matches: ReconcileMatch[] })) };
      }
      if (intent.type === "summary") return { type: "final", raw: JSON.stringify(composeSummary(result as Summary)) };
      if (intent.type === "search") {
        return {
          type: "final",
          raw: JSON.stringify(composeSearch(intent.query, (result as { transactions: Txn[] }).transactions)),
        };
      }
      if (intent.type === "invoices") {
        return {
          type: "final",
          raw: JSON.stringify(
            composeInvoices((result as { invoices: { number: string; customer_name: string; status: string; amount_cents: number }[] }).invoices),
          ),
        };
      }
      return {
        type: "final",
        raw: JSON.stringify(composeRecent((result as { transactions: Txn[] }).transactions)),
      };
    },
  };
}

function composeOverdue(result: Overdue): Answer {
  if (result.count === 0) {
    return {
      ...emptyAnswer(`No invoices are overdue as of ${formatDate(result.as_of)}.`),
      highlights: [{ label: "Overdue", value: "0" }],
    };
  }
  const lines = result.invoices.map(
    (invoice) =>
      `${invoice.number} ${invoice.customer_name} (${formatMoney(invoice.amount_cents)}, due ${formatDate(invoice.due_on)})`,
  );
  return {
    answer: `${result.count} invoices are overdue as of ${formatDate(result.as_of)}, totaling ${formatMoney(result.total_cents)}. ${lines.join(". ")}.`,
    highlights: [
      { label: "Overdue", value: String(result.count) },
      { label: "Total", value: formatMoney(result.total_cents) },
    ],
    proposed_actions: [],
    refused: false,
    refusal_reason: null,
  };
}

function composeCategorize(
  result: { suggestions: Suggestion[] },
  range: { date_from: string; date_to: string },
): Answer {
  const ready = result.suggestions.filter((row) => row.suggested_category);
  const counts = new Map<string, number>();
  for (const row of ready) {
    const name = row.suggested_category as string;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const bits = [...counts.entries()].map(([name, count]) => `${count} ${name}`);
  const proposal: ProposedAction[] =
    ready.length === 0
      ? []
      : [
          {
            tool: "categorize_transactions",
            summary: `Categorize ${ready.length} expenses`,
            args: {
              assignments: ready.map((row) => ({
                transaction_id: row.transaction_id,
                category: row.suggested_category,
              })),
            },
          },
        ];
  return {
    answer: `I can categorize ${ready.length} uncategorized expenses from ${formatDate(range.date_from)} to ${formatDate(range.date_to)}: ${bits.join(", ") || "none"}. This is a proposal. Your books stay unchanged until you approve.`,
    highlights: [...counts.entries()].slice(0, 8).map(([label, count]) => ({ label, value: String(count) })),
    proposed_actions: proposal,
    refused: false,
    refusal_reason: null,
  };
}

function composeReconcile(result: { matches: ReconcileMatch[] }): Answer {
  if (result.matches.length === 0) {
    return emptyAnswer("I found no bank lines that match open invoices.");
  }
  const lines = result.matches.map(
    (match) => `${match.invoice_number} (${formatMoney(match.amount_cents)}, confidence ${Math.round(match.confidence * 100)}%)`,
  );
  return {
    answer: `I found ${result.matches.length} bank lines that match open invoices: ${lines.join("; ")}. Approving will mark those invoices paid. Nothing is posted yet.`,
    highlights: [{ label: "Matches", value: String(result.matches.length) }],
    proposed_actions: [
      {
        tool: "apply_reconciliation",
        summary: `Confirm ${result.matches.length} matches`,
        args: {
          matches: result.matches.map((match) => ({
            transaction_id: match.transaction_id,
            invoice_id: match.invoice_id,
          })),
        },
      },
    ],
    refused: false,
    refusal_reason: null,
  };
}

function composeSummary(result: Summary): Answer {
  const year = result.date_from.slice(0, 4);
  return {
    answer: `In ${monthName(result.date_from)} ${year} the business took in ${formatMoney(result.money_in_cents)} and spent ${formatMoney(result.money_out_cents)}, for a net of ${formatMoney(result.net_cents)}.`,
    highlights: [
      { label: "In", value: formatMoney(result.money_in_cents) },
      { label: "Out", value: formatMoney(result.money_out_cents) },
      { label: "Net", value: formatMoney(result.net_cents) },
    ],
    proposed_actions: [],
    refused: false,
    refusal_reason: null,
  };
}

function composeSearch(query: string, transactions: Txn[]): Answer {
  if (transactions.length === 0) return emptyAnswer(`No transactions mention ${query}.`);
  const lines = transactions.map(
    (row) => `${formatDate(row.posted_on)} ${row.description} ${formatMoney(row.amount_cents)}`,
  );
  return {
    answer: `I found ${transactions.length} transactions matching ${query}. ${lines.join(". ")}.`,
    highlights: [{ label: "Matches", value: String(transactions.length) }],
    proposed_actions: [],
    refused: false,
    refusal_reason: null,
  };
}

function composeInvoices(invoices: { number: string; customer_name: string; status: string; amount_cents: number }[]): Answer {
  if (invoices.length === 0) return emptyAnswer("No invoices matched that filter.");
  const lines = invoices.map((row) => `${row.number} ${row.customer_name} ${row.status} ${formatMoney(row.amount_cents)}`);
  return {
    answer: `${invoices.length} invoices. ${lines.join(". ")}.`,
    highlights: [{ label: "Invoices", value: String(invoices.length) }],
    proposed_actions: [],
    refused: false,
    refusal_reason: null,
  };
}

function composeRecent(transactions: Txn[]): Answer {
  if (transactions.length === 0) return emptyAnswer("There are no transactions in this range.");
  const lines = transactions
    .slice(0, 5)
    .map((row) => `${formatDate(row.posted_on)} ${row.description} ${formatMoney(row.amount_cents)}`);
  return {
    answer: `Here are ${transactions.length} recent transactions. ${lines.join(". ")}.`,
    highlights: [{ label: "Shown", value: String(transactions.length) }],
    proposed_actions: [],
    refused: false,
    refusal_reason: null,
  };
}
