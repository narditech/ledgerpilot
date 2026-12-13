import { describe, expect, it } from "vitest";
import { dollarsToCents } from "./money";
import { runAll } from "./suite";

describe("agent evals", () => {
  it("passes the shared scenario file through MCP", async () => {
    const { results } = await runAll();
    const failed = results.filter((result) => !result.pass);
    expect(failed.map((result) => result.checks.filter((check) => !check.ok))).toEqual([]);
  }, 30_000);
});

describe("money", () => {
  it("parses dollar strings into cents", () => {
    expect(dollarsToCents("1,800.00")).toBe(180000);
    expect(dollarsToCents("-15.5")).toBe(-1550);
    expect(dollarsToCents("nope")).toBeNull();
  });
});
