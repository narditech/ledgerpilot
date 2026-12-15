import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("write and claude caps are wired", () => {
  it("returns 429 for transaction and invoice creates before writing", () => {
    const transactions = readFileSync("src/app/api/transactions/route.ts", "utf8");
    const invoices = readFileSync("src/app/api/invoices/route.ts", "utf8");
    for (const source of [transactions, invoices]) {
      const limitAt = source.indexOf("allowUserWrite");
      const writeAt = source.search(/insertTransaction|insertInvoice/);
      expect(limitAt).toBeGreaterThan(-1);
      expect(writeAt).toBeGreaterThan(limitAt);
      expect(source).toContain("status: 429");
    }
    expect(transactions).toContain("Too many transactions. Try again in a minute.");
    expect(invoices).toContain("Too many invoices. Try again in a minute.");
    expect(transactions).toContain('allowUserWrite(user.id, "transactions")');
    expect(invoices).toContain('allowUserWrite(user.id, "invoices")');
  });

  it("answers with the break message when the shared Claude cap is hit", () => {
    const source = readFileSync("src/server/copilot.ts", "utf8");
    const globalAt = source.indexOf('reserved === "global"');
    const throwAt = source.indexOf('throw new HttpError("The copilot failed."');
    expect(globalAt).toBeGreaterThan(-1);
    expect(source).toContain("ASSISTANT_BREAK_MESSAGE");
    expect(globalAt).toBeLessThan(throwAt);
  });
});
