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

describe("csv", () => {
  it("parses a header and rejects a bad row", () => {
    const parsed = parseCsv("date,description,amount\n2026-12-01,Figma,-15.00\n");
    expect(parsed.error).toBeNull();
    expect(parsed.rows[0]?.amount_cents).toBe(-1500);
    expect(parseCsv("date,description,amount\nbad,Nope,1\n").error).toMatch(/Row 2/);
  });
});
