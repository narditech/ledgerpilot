import { describe, expect, it } from "vitest";
import { rateLimit } from "../server/http";
import { reserveClaudeTokens } from "../server/repo";
import { applyTokenBudget, MAX_OUTPUT_TOKENS, runsUsedToday, selectCopilotMode } from "./usage";

describe("copilot credit policy", () => {
  it("keeps anonymous visitors on demo mode", () => {
    expect(
      selectCopilotMode({
        signedIn: false,
        providerConfigured: true,
        withinUserCap: true,
        withinBudget: true,
      }),
    ).toBe("demo");
  });

  it("uses the provider only for a signed-in user inside both caps", () => {
    expect(
      selectCopilotMode({
        signedIn: true,
        providerConfigured: true,
        withinUserCap: true,
        withinBudget: true,
      }),
    ).toBe("provider");
    expect(
      selectCopilotMode({
        signedIn: true,
        providerConfigured: true,
        withinUserCap: false,
        withinBudget: true,
      }),
    ).toBe("demo");
    expect(
      selectCopilotMode({
        signedIn: true,
        providerConfigured: true,
        withinUserCap: true,
        withinBudget: false,
      }),
    ).toBe("demo");
  });

  it("resets the daily run count and stops at the token budget", () => {
    expect(runsUsedToday(9, "2026-12-12", "2026-12-13")).toBe(0);
    expect(runsUsedToday(4, "2026-12-13", "2026-12-13")).toBe(4);
    expect(applyTokenBudget(49_000, "2026-12-13", "2026-12-13", MAX_OUTPUT_TOKENS).allowed).toBe(false);
    expect(applyTokenBudget(100, "2026-12-12", "2026-12-13", MAX_OUTPUT_TOKENS)).toEqual({
      allowed: true,
      used: MAX_OUTPUT_TOKENS,
    });
  });

  it("rate limits a key after the allowed calls", () => {
    const key = `test-${Date.now()}`;
    expect(rateLimit(key, 2, 60_000)).toBe(true);
    expect(rateLimit(key, 2, 60_000)).toBe(true);
    expect(rateLimit(key, 2, 60_000)).toBe(false);
  });

  it("reserves tokens against the shared daily budget", async () => {
    expect(await reserveClaudeTokens(MAX_OUTPUT_TOKENS)).toBe(true);
    expect(await reserveClaudeTokens(50_000)).toBe(false);
  });
});
