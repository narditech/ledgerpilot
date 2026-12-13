export type Category = {
  id: string;
  user_id: string;
  name: string;
  kind: "income" | "expense";
};

export type Transaction = {
  id: string;
  user_id: string;
  posted_on: string;
  description: string;
  amount_cents: number;
  category_id: string | null;
  source: string;
};

export type Invoice = {
  id: string;
  user_id: string;
  number: string;
  customer_name: string;
  issued_on: string;
  due_on: string;
  amount_cents: number;
  status: "draft" | "open" | "paid" | "void";
  paid_on: string | null;
};

export type Match = {
  id: string;
  user_id: string;
  transaction_id: string;
  invoice_id: string;
  status: "proposed" | "confirmed" | "rejected";
  confidence: number;
};

export type Ledger = {
  categories: Category[];
  transactions: Transaction[];
  invoices: Invoice[];
  matches: Match[];
};

export type Highlight = { label: string; value: string };

export type ProposedAction = {
  tool: "categorize_transactions" | "apply_reconciliation";
  summary: string;
  args: Record<string, unknown>;
};

export type Answer = {
  answer: string;
  highlights: Highlight[];
  proposed_actions: ProposedAction[];
  refused: boolean;
  refusal_reason: string | null;
};

export type Trace = {
  step: number;
  kind: "guardrail" | "tool_call" | "tool_result" | "proposal" | "retry" | "final";
  name?: string;
  payload: unknown;
};

export type Observation = {
  name: string;
  arguments: Record<string, unknown>;
  result: unknown;
};

export type ModelTurn =
  | { type: "tool"; name: string; arguments: Record<string, unknown> }
  | { type: "final"; raw: string }
  | { type: "refuse"; code: string; reason: string };

export type ModelContext = {
  question: string;
  asOf: string;
  observations: Observation[];
  note?: string;
};

export type Model = {
  next(ctx: ModelContext): Promise<ModelTurn>;
};

export type ToolClient = {
  call(name: string, args: Record<string, unknown>): Promise<unknown>;
};

export type AgentResult = {
  answer: Answer;
  traces: Trace[];
  proposals: ProposedAction[];
  refused: boolean;
  retries: number;
};

export const PLAN_LIMITS = { free: 12, pro: 300 } as const;
export type Plan = keyof typeof PLAN_LIMITS;

export const WRITE_TOOLS = ["categorize_transactions", "apply_reconciliation"] as const;
