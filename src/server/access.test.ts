import { describe, expect, it } from "vitest";
import { parseCsv } from "../domain/csv";
import { handleStripeEvent, planForStatus } from "./billing";
import { sql } from "./db";
import { categoryBelongsToUser, ensureUser, insertTransaction, loadUserLedger, recordStripeEvent } from "./repo";

describe("tenant isolation", () => {
  it("keeps each user's books separate", async () => {
    await ensureUser("user_a", "a@example.com", "Ada");
    await ensureUser("user_b", "b@example.com", "Bea");
    await insertTransaction({
      userId: "user_a",
      postedOn: "2026-12-01",
      description: "Secret vendor only Ada",
      amountCents: -500,
      categoryId: null,
      source: "manual",
    });
    const ada = await loadUserLedger("user_a");
    const bea = await loadUserLedger("user_b");
    expect(ada.transactions.every((row) => row.user_id === "user_a")).toBe(true);
    expect(bea.transactions.every((row) => row.user_id === "user_b")).toBe(true);
    expect(bea.transactions.some((row) => row.description.includes("Secret vendor"))).toBe(false);
    expect(ada.invoices.some((row) => row.number === "INV-1041")).toBe(true);
  });

  it("accepts only a category that belongs to the signed-in user", async () => {
    await ensureUser("user_cat_a", "cata@example.com", "Ada");
    await ensureUser("user_cat_b", "catb@example.com", "Bea");
    const ada = await loadUserLedger("user_cat_a");
    const own = ada.categories[0]?.id;
    expect(own).toBeTruthy();
    expect(await categoryBelongsToUser("user_cat_a", own as string)).toBe(true);
    expect(await categoryBelongsToUser("user_cat_b", own as string)).toBe(false);
    expect(await categoryBelongsToUser("user_cat_a", "cat_does_not_exist")).toBe(false);
  });

  it("does not put the account id inside book record ids", async () => {
    const userId = "user_opaque_books";
    await ensureUser(userId, "opaque@example.com", "Ada");
    const books = await loadUserLedger(userId);
    const ids = [...books.categories, ...books.transactions, ...books.invoices].map((row) => row.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.some((id) => id.includes(userId))).toBe(false);
    expect(books.transactions.some((row) => row.description === "Figma Professional")).toBe(true);
  });

  it("rewrites stored ids that still contain the account id", async () => {
    const userId = "user_leak_fix";
    await ensureUser(userId, "leak@example.com", "Ada");
    const leaked = `${userId}__shown-in-trace`;
    await sql(
      `insert into transactions (id, user_id, posted_on, description, amount_cents, source)
       values ($1, $2, '2026-12-01', 'Visible trace row', -100, 'manual')`,
      [leaked, userId],
    );
    const books = await loadUserLedger(userId);
    expect(books.transactions.some((row) => row.description === "Visible trace row")).toBe(true);
    expect(books.transactions.some((row) => row.id.includes(userId))).toBe(false);
  });
  it("rewrites older rows with categories and reconciliation matches without breaking the books", async () => {
    const userId = "user_old_rows";
    await ensureUser(userId, "old@example.com", "Ada");
    const cat = `${userId}__cat_legacy`;
    const txn = `${userId}__txn_legacy`;
    const inv = `${userId}__inv_legacy`;
    const match = `${userId}__match_legacy`;
    await sql("insert into categories (id, user_id, name, kind) values ($1, $2, 'Legacy software', 'expense')", [cat, userId]);
    await sql(
      `insert into transactions (id, user_id, posted_on, description, amount_cents, category_id, source)
       values ($1, $2, '2026-12-02', 'Legacy payment INV-9001', 5000, $3, 'manual')`,
      [txn, userId, cat],
    );
    await sql(
      `insert into invoices (id, user_id, number, customer_name, issued_on, due_on, amount_cents, status)
       values ($1, $2, 'INV-9001', 'Legacy Co', '2026-11-01', '2026-11-15', 5000, 'open')`,
      [inv, userId],
    );
    await sql(
      `insert into reconciliation_matches (id, user_id, transaction_id, invoice_id, status, confidence)
       values ($1, $2, $3, $4, 'proposed', 0.9)`,
      [match, userId, txn, inv],
    );

    const books = await loadUserLedger(userId);
    const ids = [...books.categories, ...books.transactions, ...books.invoices].map((row) => row.id);
    expect(ids.some((id) => id.includes(userId))).toBe(false);
    const legacyCategory = books.categories.find((row) => row.name === "Legacy software");
    expect(legacyCategory).toBeDefined();
    const legacyTxn = books.transactions.find((row) => row.description === "Legacy payment INV-9001");
    expect(legacyTxn?.category_id).toBe(legacyCategory?.id);
    const legacyInvoice = books.invoices.find((row) => row.number === "INV-9001");
    const matches = await sql<{ id: string; transaction_id: string; invoice_id: string }>(
      "select id, transaction_id, invoice_id from reconciliation_matches where user_id = $1",
      [userId],
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].id.includes(userId)).toBe(false);
    expect(matches[0].transaction_id).toBe(legacyTxn?.id);
    expect(matches[0].invoice_id).toBe(legacyInvoice?.id);

    await expect(loadUserLedger(userId)).resolves.toBeDefined();
  });
});

describe("stripe plan updates", () => {
  it("maps subscription status and ignores duplicate events", async () => {
    expect(planForStatus("active")).toBe("pro");
    expect(planForStatus("trialing")).toBe("pro");
    expect(planForStatus("canceled")).toBe("free");
    await ensureUser("user_stripe", "pay@example.com", "Pay");
    const event = {
      id: "evt_test_checkout",
      type: "checkout.session.completed",
      data: { object: { client_reference_id: "user_stripe", customer: "cus_test", subscription: "sub_test" } },
    };
    const first = await handleStripeEvent(event);
    const second = await handleStripeEvent(event);
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    const { sql } = await import("./db");
    const rows = await sql<{ plan: string }>("select plan from users where id = $1", ["user_stripe"]);
    expect(rows[0]?.plan).toBe("pro");
    expect(await recordStripeEvent("evt_other", "customer.subscription.deleted")).toBe(true);
  });
});

describe("first sign-in", () => {
  it("seeds the sample books once when the first pages load in parallel", async () => {
    await Promise.all([1, 2, 3].map(() => ensureUser("user_parallel", null, null)));
    const [row] = await sql<{ n: number; distinct_n: number }>(
      `select count(*)::int as n, count(distinct (posted_on, description, amount_cents))::int as distinct_n
       from transactions where user_id = $1`,
      ["user_parallel"],
    );
    expect(row.n).toBeGreaterThan(0);
    expect(row.n).toBe(row.distinct_n);
  });
});

describe("stripe retries", () => {
  it("applies the event on retry when the first delivery failed", async () => {
    await ensureUser("user_retry", null, null);
    const event = {
      id: "evt_retry",
      type: "checkout.session.completed",
      data: { object: { client_reference_id: "user_retry", customer: "cus_retry", subscription: "sub_retry" } },
    };
    await sql("alter table users add constraint fail_once check (id <> 'user_retry' or plan = 'free')");
    await expect(handleStripeEvent(event)).rejects.toThrow();
    await sql("alter table users drop constraint fail_once");
    expect(await handleStripeEvent(event)).toEqual({ duplicate: false });
    const rows = await sql<{ plan: string }>("select plan from users where id = $1", ["user_retry"]);
    expect(rows[0]?.plan).toBe("pro");
  });
});

describe("csv", () => {
  it("parses a header and rejects a bad row", () => {
    const parsed = parseCsv("date,description,amount\n2026-12-01,Figma,-15.00\n");
    expect(parsed.error).toBeNull();
    expect(parsed.rows[0]?.amount_cents).toBe(-1500);
    expect(parseCsv("date,description,amount\nbad,Nope,1\n").error).toMatch(/Row 2/);
  });
});
