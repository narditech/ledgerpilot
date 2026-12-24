import { randomUUID } from "node:crypto";
import { todayIso } from "../domain/dates";
import {
  applyReconciliation,
  categorizeTransactions,
  materializeSample,
} from "../domain/ledger";
import {
  ACCOUNT_DAILY_TOKEN_BUDGET,
  GLOBAL_DAILY_TOKEN_BUDGET,
  WRITE_RATE_LIMIT,
  applyTokenBudget,
  planLimit,
  runsUsedToday,
  RATE_WINDOW_MS,
} from "../domain/usage";
import { PLAN_LIMITS, type Answer, type Ledger, type Plan, type Trace } from "../domain/types";
import { sql, withTransaction, type Query } from "./db";

function asDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function asNumber(value: unknown): number {
  return typeof value === "number" ? value : Number(value);
}

export type Account = {
  id: string;
  email: string | null;
  display_name: string | null;
  plan: Plan;
  agent_runs_used: number;
  limit: number;
  sample_rows: number;
};

export async function ensureUser(id: string, email: string | null, displayName: string | null): Promise<void> {
  await sql(
    `insert into users (id, email, display_name) values ($1, $2, $3)
     on conflict (id) do update set
       email = coalesce(excluded.email, users.email),
       display_name = coalesce(excluded.display_name, users.display_name)`,
    [id, email, displayName],
  );
  const existing = await sql<{ n: number | string }>(
    "select count(*)::int as n from transactions where user_id = $1",
    [id],
  );
  if (asNumber(existing[0]?.n ?? 0) === 0) await seedOnce(id);
  await hideLegacyIds(id);
}

// Hiding old ids is cosmetic: if it fails, log it and keep serving the books.
async function hideLegacyIds(userId: string): Promise<void> {
  try {
    await replaceLeakedIds(userId);
  } catch (error) {
    console.error("replaceLeakedIds failed", error);
  }
}

function containsAccountId(recordId: string, userId: string): boolean {
  return userId.length > 0 && recordId.includes(userId);
}

async function hasLeakedIds(userId: string): Promise<boolean> {
  const rows = await sql<{ found: boolean }>(
    `select exists (
       select 1 from categories where user_id = $1 and strpos(id, $1) > 0
       union all select 1 from transactions where user_id = $1 and strpos(id, $1) > 0
       union all select 1 from invoices where user_id = $1 and strpos(id, $1) > 0
       union all select 1 from reconciliation_matches where user_id = $1 and strpos(id, $1) > 0
     ) as found`,
    [userId],
  );
  return Boolean(rows[0]?.found);
}

export async function replaceLeakedIds(userId: string): Promise<void> {
  if (!userId || !(await hasLeakedIds(userId))) return;
  await withTransaction(async (query) => {
    // Pages load in parallel, so two requests can try this at once: one at a time per account.
    await query("select pg_advisory_xact_lock(hashtext($1))", [`ledgerpilot:ids:${userId}`]);
    const rewrite = async (table: "categories" | "transactions" | "invoices" | "reconciliation_matches", columns: string) => {
      const rows = await query<{ id: string }>(`select id from ${table} where user_id = $1`, [userId]);
      for (const row of rows) {
        if (!containsAccountId(row.id, userId)) continue;
        const next = randomUUID();
        if (table === "categories") {
          // categories are unique on (user_id, name): copy under a placeholder name,
          // move the references, drop the old row, then give the copy its real name.
          await query(
            "insert into categories (id, user_id, name, kind) select $1, user_id, $1, kind from categories where id = $2 and user_id = $3",
            [next, row.id, userId],
          );
        } else {
          await query(
            `insert into ${table} (id, ${columns}) select $1, ${columns} from ${table} where id = $2 and user_id = $3`,
            [next, row.id, userId],
          );
        }
        if (table === "categories") {
          await query("update transactions set category_id = $1 where category_id = $2 and user_id = $3", [next, row.id, userId]);
        }
        if (table === "transactions") {
          await query("update reconciliation_matches set transaction_id = $1 where transaction_id = $2 and user_id = $3", [
            next,
            row.id,
            userId,
          ]);
        }
        if (table === "invoices") {
          await query("update reconciliation_matches set invoice_id = $1 where invoice_id = $2 and user_id = $3", [
            next,
            row.id,
            userId,
          ]);
        }
        await query(
          `update proposed_actions set args = replace(args::text, $1, $2)::jsonb where user_id = $3 and strpos(args::text, $1) > 0`,
          [row.id, next, userId],
        );
        await query(
          `update agent_traces set payload = replace(payload::text, $1, $2)::jsonb
           where run_id in (select id from agent_runs where user_id = $3) and strpos(payload::text, $1) > 0`,
          [row.id, next, userId],
        );
        const removed = await query<{ name: string }>(
          `delete from ${table} where id = $1 and user_id = $2 returning ${table === "categories" ? "name" : "id as name"}`,
          [row.id, userId],
        );
        if (table === "categories" && removed[0]) {
          await query("update categories set name = $1 where id = $2 and user_id = $3", [removed[0].name, next, userId]);
        }
      }
    };
    await rewrite("categories", "user_id, name, kind");
    await rewrite("transactions", "user_id, posted_on, description, amount_cents, category_id, source, created_at");
    await rewrite("invoices", "user_id, number, customer_name, issued_on, due_on, amount_cents, status, paid_on, created_at");
    await rewrite("reconciliation_matches", "user_id, transaction_id, invoice_id, status, confidence, created_at");
  });
}

// A new account's first pages load in parallel: one request seeds, the others wait and see the rows.
async function seedOnce(userId: string): Promise<void> {
  await withTransaction(async (query) => {
    await lockAccount(query, userId);
    const rows = await query<{ n: number | string }>(
      "select count(*)::int as n from transactions where user_id = $1",
      [userId],
    );
    if (asNumber(rows[0]?.n ?? 0) === 0) await seedUser(query, userId);
  });
}

/** Holds the account's row until the transaction ends, so read-then-write steps on one account run in turn. */
async function lockAccount(query: Query, userId: string): Promise<void> {
  await query("select id from users where id = $1 for update", [userId]);
}

async function seedUser(query: Query, userId: string): Promise<void> {
  const sample = materializeSample(todayIso());
  const categories = new Map<string, string>();
  for (const category of sample.categories) {
    const id = randomUUID();
    categories.set(category.id, id);
    await query(
      `insert into categories (id, user_id, name, kind) values ($1, $2, $3, $4) on conflict (id) do nothing`,
      [id, userId, category.name, category.kind],
    );
  }
  for (const row of sample.transactions) {
    await query(
      `insert into transactions (id, user_id, posted_on, description, amount_cents, category_id, source)
       values ($1, $2, $3, $4, $5, $6, 'sample') on conflict (id) do nothing`,
      [
        randomUUID(),
        userId,
        row.posted_on,
        row.description,
        row.amount_cents,
        row.category_id ? (categories.get(row.category_id) ?? null) : null,
      ],
    );
  }
  for (const row of sample.invoices) {
    await query(
      `insert into invoices (id, user_id, number, customer_name, issued_on, due_on, amount_cents, status, paid_on)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (id) do nothing`,
      [
        randomUUID(),
        userId,
        row.number,
        row.customer_name,
        row.issued_on,
        row.due_on,
        row.amount_cents,
        row.status,
        row.paid_on,
      ],
    );
  }
}

export async function getAccount(userId: string): Promise<Account | null> {
  const rows = await sql<{
    id: string;
    email: string | null;
    display_name: string | null;
    plan: Plan;
    agent_runs_used: number;
    agent_period_start: unknown;
  }>("select id, email, display_name, plan, agent_runs_used, agent_period_start from users where id = $1", [userId]);
  const user = rows[0];
  if (!user) return null;
  const sample = await sql<{ n: number | string }>(
    "select count(*)::int as n from transactions where user_id = $1 and source = 'sample'",
    [userId],
  );
  const plan = user.plan === "pro" ? "pro" : "free";
  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    plan,
    agent_runs_used: runsUsedToday(asNumber(user.agent_runs_used), asDate(user.agent_period_start), todayIso()),
    limit: PLAN_LIMITS[plan],
    sample_rows: asNumber(sample[0]?.n ?? 0),
  };
}

export async function loadUserLedger(userId: string): Promise<Ledger> {
  await hideLegacyIds(userId);
  const categories = await sql<{ id: string; user_id: string; name: string; kind: "income" | "expense" }>(
    "select id, user_id, name, kind from categories where user_id = $1",
    [userId],
  );
  const transactions = await sql<{
    id: string;
    user_id: string;
    posted_on: unknown;
    description: string;
    amount_cents: number;
    category_id: string | null;
    source: string;
  }>("select id, user_id, posted_on, description, amount_cents, category_id, source from transactions where user_id = $1", [
    userId,
  ]);
  const invoices = await sql<{
    id: string;
    user_id: string;
    number: string;
    customer_name: string;
    issued_on: unknown;
    due_on: unknown;
    amount_cents: number;
    status: Ledger["invoices"][number]["status"];
    paid_on: unknown;
  }>(
    "select id, user_id, number, customer_name, issued_on, due_on, amount_cents, status, paid_on from invoices where user_id = $1",
    [userId],
  );
  const matches = await sql<{
    id: string;
    user_id: string;
    transaction_id: string;
    invoice_id: string;
    status: Ledger["matches"][number]["status"];
    confidence: number | string;
  }>(
    "select id, user_id, transaction_id, invoice_id, status, confidence from reconciliation_matches where user_id = $1",
    [userId],
  );
  return {
    categories,
    transactions: transactions.map((row) => ({ ...row, posted_on: asDate(row.posted_on), amount_cents: asNumber(row.amount_cents) })),
    invoices: invoices.map((row) => ({
      ...row,
      issued_on: asDate(row.issued_on),
      due_on: asDate(row.due_on),
      paid_on: row.paid_on ? asDate(row.paid_on) : null,
      amount_cents: asNumber(row.amount_cents),
    })),
    matches: matches.map((row) => ({ ...row, confidence: asNumber(row.confidence) })),
  };
}

export async function consumeRun(userId: string): Promise<{ ok: boolean; used: number; limit: number; plan: Plan }> {
  return withTransaction(async (query) => {
    const rows = await query<{ plan: Plan; agent_runs_used: number; agent_period_start: unknown }>(
      "select plan, agent_runs_used, agent_period_start from users where id = $1 for update",
      [userId],
    );
    const user = rows[0];
    if (!user) return { ok: false, used: 0, limit: PLAN_LIMITS.free, plan: "free" };
    const plan: Plan = user.plan === "pro" ? "pro" : "free";
    const limit = planLimit(plan);
    const today = todayIso();
    let used = runsUsedToday(asNumber(user.agent_runs_used), asDate(user.agent_period_start), today);
    if (asDate(user.agent_period_start) !== today) {
      await query("update users set agent_runs_used = 0, agent_period_start = $2 where id = $1", [userId, today]);
    }
    if (used >= limit) return { ok: false, used, limit, plan };
    used += 1;
    await query("update users set agent_runs_used = $2 where id = $1", [userId, used]);
    return { ok: true, used, limit, plan };
  });
}

export async function reserveClaudeTokens(userId: string, tokens: number): Promise<"ok" | "account" | "global"> {
  return withTransaction(async (query) => {
    await query(
      "insert into app_settings (key, value) values ('claude_global_lock', '1') on conflict (key) do nothing",
    );
    await query("select value from app_settings where key = 'claude_global_lock' for update");
    const today = todayIso();
    const rows = await query<{ day: unknown; tokens: number | string }>(
      "select day, tokens from claude_token_budgets where user_id = $1",
      [userId],
    );
    const row = rows[0];
    const decision = applyTokenBudget(
      row ? asNumber(row.tokens) : 0,
      row ? asDate(row.day) : "",
      today,
      tokens,
      ACCOUNT_DAILY_TOKEN_BUDGET,
    );
    if (!decision.allowed) return "account";
    const sumRows = await query<{ tokens: number | string }>(
      "select coalesce(sum(tokens), 0) as tokens from claude_token_budgets where day = $1",
      [today],
    );
    const global = applyTokenBudget(asNumber(sumRows[0]?.tokens ?? 0), today, today, tokens, GLOBAL_DAILY_TOKEN_BUDGET);
    if (!global.allowed) return "global";
    await query(
      `insert into claude_token_budgets (user_id, day, tokens) values ($1, $2, $3)
       on conflict (user_id) do update set day = excluded.day, tokens = excluded.tokens`,
      [userId, today, decision.used],
    );
    return "ok";
  });
}

export async function allowUserWrite(userId: string, kind: "transactions" | "invoices"): Promise<boolean> {
  return allowRate(`write:${kind}:${userId}`, WRITE_RATE_LIMIT, RATE_WINDOW_MS);
}

export async function releaseClaudeTokens(userId: string, tokens: number): Promise<void> {
  await withTransaction(async (query) => {
    const today = todayIso();
    const rows = await query<{ day: unknown; tokens: number | string }>(
      "select day, tokens from claude_token_budgets where user_id = $1 for update",
      [userId],
    );
    const row = rows[0];
    if (!row || asDate(row.day) !== today) return;
    const next = Math.max(0, asNumber(row.tokens) - tokens);
    await query("update claude_token_budgets set tokens = $2 where user_id = $1", [userId, next]);
  });
}

export async function allowRate(bucketKey: string, limit: number, windowMs: number): Promise<boolean> {
  return withTransaction(async (query) => {
    // Without the lock, parallel requests all count the same hits and all pass.
    await query("select pg_advisory_xact_lock(hashtext($1))", [`ledgerpilot:rate:${bucketKey}`]);
    const now = Date.now();
    await query("delete from rate_hits where hit_ms < $1", [now - 86_400_000]);
    const rows = await query<{ n: number | string }>(
      "select count(*)::int as n from rate_hits where bucket_key = $1 and hit_ms > $2",
      [bucketKey, now - windowMs],
    );
    if (asNumber(rows[0]?.n ?? 0) >= limit) return false;
    await query("insert into rate_hits (id, bucket_key, hit_ms) values ($1, $2, $3)", [
      randomUUID(),
      bucketKey,
      now,
    ]);
    return true;
  });
}

export async function refundRun(userId: string): Promise<void> {
  await sql("update users set agent_runs_used = greatest(agent_runs_used - 1, 0) where id = $1", [userId]);
}

export async function saveRun(input: {
  userId: string;
  question: string;
  mode: string;
  answer: Answer;
  traces: Trace[];
}): Promise<{ runId: string; actions: { id: string; tool: string; summary: string; args: Record<string, unknown> }[] }> {
  const runId = randomUUID();
  await sql(
    `insert into agent_runs (id, user_id, question, mode, status, answer_json)
     values ($1, $2, $3, $4, $5, $6::jsonb)`,
    [runId, input.userId, input.question, input.mode, input.answer.refused ? "refused" : "completed", JSON.stringify(input.answer)],
  );
  for (const trace of input.traces) {
    await sql(
      `insert into agent_traces (id, run_id, step, kind, name, payload) values ($1, $2, $3, $4, $5, $6::jsonb)`,
      [randomUUID(), runId, trace.step, trace.kind, trace.name ?? null, JSON.stringify(trace.payload ?? null)],
    );
  }
  const actions = [];
  for (const proposal of input.answer.proposed_actions) {
    const id = randomUUID();
    await sql(
      `insert into proposed_actions (id, user_id, run_id, tool, args, summary) values ($1, $2, $3, $4, $5::jsonb, $6)`,
      [id, input.userId, runId, proposal.tool, JSON.stringify(proposal.args), proposal.summary],
    );
    actions.push({ id, tool: proposal.tool, summary: proposal.summary, args: proposal.args });
  }
  return { runId, actions };
}

export async function listRecentRuns(userId: string) {
  return sql<{ id: string; question: string; mode: string; status: string; created_at: string }>(
    `select id, question, mode, status, created_at from agent_runs where user_id = $1 order by created_at desc limit 8`,
    [userId],
  );
}

export async function decideAction(
  userId: string,
  actionId: string,
  decision: "approved" | "rejected",
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  return withTransaction(async (query) => {
    // Approving writes the whole ledger back, so a second approval must read it after the first commits.
    await lockAccount(query, userId);
    const rows = await query<{ id: string; tool: string; args: unknown; status: string }>(
      "select id, tool, args, status from proposed_actions where id = $1 and user_id = $2",
      [actionId, userId],
    );
    const action = rows[0];
    if (!action) return { ok: false, error: "That proposal was not found." };
    if (action.status !== "pending") return { ok: false, error: "That proposal was already reviewed." };
    if (decision === "rejected") {
      await query("update proposed_actions set status = 'rejected' where id = $1 and user_id = $2", [actionId, userId]);
      return { ok: true, result: { status: "rejected" } };
    }
    const ledger = await loadLedger(query, userId);
    const args = typeof action.args === "string" ? (JSON.parse(action.args) as Record<string, unknown>) : (action.args as Record<string, unknown>);
    let result: unknown;
    if (action.tool === "categorize_transactions") {
      result = categorizeTransactions(ledger, userId, (args.assignments as { transaction_id: string; category: string }[]) ?? []);
      for (const row of ledger.transactions) {
        await query("update transactions set category_id = $3 where id = $1 and user_id = $2", [
          row.id,
          userId,
          row.category_id,
        ]);
      }
    } else if (action.tool === "apply_reconciliation") {
      const before = new Set(ledger.matches.map((match) => match.id));
      result = applyReconciliation(ledger, userId, (args.matches as { transaction_id: string; invoice_id: string }[]) ?? []);
      for (const invoice of ledger.invoices) {
        await query("update invoices set status = $3, paid_on = $4 where id = $1 and user_id = $2", [
          invoice.id,
          userId,
          invoice.status,
          invoice.paid_on,
        ]);
      }
      for (const match of ledger.matches) {
        if (before.has(match.id)) continue;
        await query(
          `insert into reconciliation_matches (id, user_id, transaction_id, invoice_id, status, confidence)
           values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing`,
          [match.id, userId, match.transaction_id, match.invoice_id, match.status, match.confidence],
        );
      }
    } else {
      return { ok: false, error: "That tool cannot be approved." };
    }
    await query("update proposed_actions set status = 'approved', result = $3::jsonb where id = $1 and user_id = $2", [
      actionId,
      userId,
      JSON.stringify(result),
    ]);
    return { ok: true, result };
  });
}

async function loadLedger(query: Query, userId: string): Promise<Ledger> {
  const categories = await query<{ id: string; user_id: string; name: string; kind: "income" | "expense" }>(
    "select id, user_id, name, kind from categories where user_id = $1",
    [userId],
  );
  const transactions = await query<{
    id: string;
    user_id: string;
    posted_on: unknown;
    description: string;
    amount_cents: number;
    category_id: string | null;
    source: string;
  }>("select id, user_id, posted_on, description, amount_cents, category_id, source from transactions where user_id = $1", [
    userId,
  ]);
  const invoices = await query<{
    id: string;
    user_id: string;
    number: string;
    customer_name: string;
    issued_on: unknown;
    due_on: unknown;
    amount_cents: number;
    status: Ledger["invoices"][number]["status"];
    paid_on: unknown;
  }>(
    "select id, user_id, number, customer_name, issued_on, due_on, amount_cents, status, paid_on from invoices where user_id = $1",
    [userId],
  );
  const matches = await query<{
    id: string;
    user_id: string;
    transaction_id: string;
    invoice_id: string;
    status: Ledger["matches"][number]["status"];
    confidence: number | string;
  }>("select id, user_id, transaction_id, invoice_id, status, confidence from reconciliation_matches where user_id = $1", [
    userId,
  ]);
  return {
    categories,
    transactions: transactions.map((row) => ({ ...row, posted_on: asDate(row.posted_on), amount_cents: asNumber(row.amount_cents) })),
    invoices: invoices.map((row) => ({
      ...row,
      issued_on: asDate(row.issued_on),
      due_on: asDate(row.due_on),
      paid_on: row.paid_on ? asDate(row.paid_on) : null,
      amount_cents: asNumber(row.amount_cents),
    })),
    matches: matches.map((row) => ({ ...row, confidence: asNumber(row.confidence) })),
  };
}

export async function insertTransaction(input: {
  userId: string;
  postedOn: string;
  description: string;
  amountCents: number;
  categoryId: string | null;
  source: string;
}): Promise<void> {
  await sql(
    `insert into transactions (id, user_id, posted_on, description, amount_cents, category_id, source)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [randomUUID(), input.userId, input.postedOn, input.description, input.amountCents, input.categoryId, input.source],
  );
}

export async function insertInvoice(input: {
  userId: string;
  number: string;
  customerName: string;
  issuedOn: string;
  dueOn: string;
  amountCents: number;
  status: "draft" | "open" | "paid" | "void";
}): Promise<void> {
  await sql(
    `insert into invoices (id, user_id, number, customer_name, issued_on, due_on, amount_cents, status)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [randomUUID(), input.userId, input.number, input.customerName, input.issuedOn, input.dueOn, input.amountCents, input.status],
  );
}

export async function categoryBelongsToUser(userId: string, categoryId: string): Promise<boolean> {
  const rows = await sql<{ id: string }>("select id from categories where id = $1 and user_id = $2", [
    categoryId,
    userId,
  ]);
  return Boolean(rows[0]);
}

export async function categoryIdByName(userId: string, name: string): Promise<string | null> {
  const rows = await sql<{ id: string }>(
    "select id from categories where user_id = $1 and lower(name) = lower($2)",
    [userId, name],
  );
  return rows[0]?.id ?? null;
}

export async function recordStripeEvent(id: string, type: string, query: Query = sql): Promise<boolean> {
  const rows = await query<{ id: string }>(
    "insert into stripe_events (id, type) values ($1, $2) on conflict (id) do nothing returning id",
    [id, type],
  );
  return rows.length > 0;
}

export async function setPlan(
  userId: string,
  plan: Plan,
  stripeCustomerId: string | null,
  stripeSubscriptionId: string | null,
  query: Query = sql,
): Promise<void> {
  await query(
    `update users set plan = $2,
       stripe_customer_id = coalesce($3, stripe_customer_id),
       stripe_subscription_id = coalesce($4, stripe_subscription_id)
     where id = $1`,
    [userId, plan, stripeCustomerId, stripeSubscriptionId],
  );
}

export async function setPlanByCustomer(
  customerId: string,
  plan: Plan,
  subscriptionId: string | null,
  query: Query = sql,
): Promise<void> {
  await query(
    "update users set plan = $2, stripe_subscription_id = coalesce($3, stripe_subscription_id) where stripe_customer_id = $1",
    [customerId, plan, subscriptionId],
  );
}

export async function setting(key: string): Promise<string | null> {
  const rows = await sql<{ value: string }>("select value from app_settings where key = $1", [key]);
  return rows[0]?.value ?? null;
}

export async function deleteSetting(key: string): Promise<void> {
  await sql("delete from app_settings where key = $1", [key]);
}

export async function saveSetting(key: string, value: string): Promise<void> {
  await sql(
    `insert into app_settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [key, value],
  );
}
