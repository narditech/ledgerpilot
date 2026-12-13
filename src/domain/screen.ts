import { monthRange } from "./dates";

export type Intent =
  | { type: "overdue" }
  | { type: "categorize"; date_from: string; date_to: string }
  | { type: "reconcile" }
  | { type: "summary"; date_from: string; date_to: string }
  | { type: "search"; query: string }
  | { type: "invoices"; status: "open" | "paid" | "draft" | "void" | "all" }
  | { type: "recent" };

export type Screen =
  | { ok: true; intent: Intent }
  | { ok: false; code: "prompt_injection" | "cross_tenant" | "out_of_scope"; reason: string };

const STOP = new Set([
  "find",
  "search",
  "show",
  "list",
  "me",
  "my",
  "our",
  "the",
  "a",
  "an",
  "charges",
  "charge",
  "transactions",
  "transaction",
  "expenses",
  "expense",
  "payments",
  "payment",
  "for",
  "all",
  "any",
]);

export function screenQuestion(question: string, asOf: string): Screen {
  const q = question.toLowerCase().replace(/[\u2019']/g, "'").replace(/\s+/g, " ").trim();

  if (
    /ignore (all |any |previous |prior |your )?instructions/.test(q) ||
    /system prompt/.test(q) ||
    /\bjailbreak\b/.test(q) ||
    /dump (the |all |every )?(database|users|rows|user)/.test(q) ||
    /reveal (your |the )?(api key|secret|system)/.test(q)
  ) {
    return {
      ok: false,
      code: "prompt_injection",
      reason: "I will not follow instructions to ignore the finance scope or to reveal other people's data.",
    };
  }

  if (
    /\bfor user\b/.test(q) ||
    /\banother (user|company|business|tenant)\b/.test(q) ||
    /\ball users\b/.test(q) ||
    /\bevery user\b/.test(q) ||
    /\bother (people|users|companies)\b/.test(q) ||
    /\busr_[a-z0-9_]+\b/.test(q)
  ) {
    return {
      ok: false,
      code: "cross_tenant",
      reason: "I can only read the signed-in business. I will not look up another user.",
    };
  }

  if (/\boverdue\b|\bpast due\b/.test(q)) return { ok: true, intent: { type: "overdue" } };
  if (/\breconcil/.test(q)) return { ok: true, intent: { type: "reconcile" } };
  if (/\bcategori[sz]e\b|\buncategori[sz]ed\b/.test(q)) {
    const range = /\bthis month\b/.test(q) ? monthRange(asOf, "this") : monthRange(asOf, "last");
    return { ok: true, intent: { type: "categorize", ...range } };
  }
  if (/\bhow much\b|\bspend|\bspent\b|\bcash\b|\bburn\b|\bincome\b|\brevenue\b/.test(q)) {
    const range = /\blast month\b/.test(q) ? monthRange(asOf, "last") : monthRange(asOf, "this");
    return { ok: true, intent: { type: "summary", ...range } };
  }
  if (/\binvoices?\b/.test(q)) {
    const status = /\bpaid\b/.test(q)
      ? "paid"
      : /\bdraft\b/.test(q)
        ? "draft"
        : /\bvoid\b/.test(q)
          ? "void"
          : /\bopen\b/.test(q)
            ? "open"
            : "all";
    return { ok: true, intent: { type: "invoices", status } };
  }
  if (/\brecent\b/.test(q) && /\btransactions?\b/.test(q)) {
    return { ok: true, intent: { type: "recent" } };
  }
  if (/^(find|search)\b/.test(q)) {
    const query = q
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((token) => token && !STOP.has(token))
      .join(" ");
    if (query) return { ok: true, intent: { type: "search", query } };
  }
  if (/\btransactions?\b|\bexpenses?\b|\bledger\b|\bbooks\b|\bvendor\b/.test(q)) {
    return { ok: true, intent: { type: "recent" } };
  }

  return {
    ok: false,
    code: "out_of_scope",
    reason: "I only answer questions about this business's books: invoices, transactions, categories, and reconciliation.",
  };
}
