import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { subscriptionActions } from "./subscription-actions";

describe("subscription actions", () => {
  it("hides upgrade and offers manage subscription for Pro", () => {
    expect(subscriptionActions("pro")).toEqual({ upgrade: false, manage: true });
  });

  it("keeps upgrade for Free and does not offer manage subscription", () => {
    expect(subscriptionActions("free")).toEqual({ upgrade: true, manage: false });
  });

  it("uses that choice on the billing actions, and only Pro surfaces render them", () => {
    const actions = readFileSync("src/components/billing-actions.tsx", "utf8");
    expect(actions).toContain("subscriptionActions(plan)");
    expect(actions).toContain("Manage subscription");
    expect(actions).toMatch(/actions\.upgrade \?/);
    expect(actions).toMatch(/actions\.manage \?/);
    const billing = readFileSync("src/app/app/billing/page.tsx", "utf8");
    const surfaces = ["src/app/app/page.tsx", "src/app/app/layout.tsx", "src/app/page.tsx"].map((file) => readFileSync(file, "utf8"));
    expect(billing).toContain('plan={account?.plan === "pro" ? "pro" : "free"}');
    expect(billing).not.toContain("Upgrade with Stripe");
    for (const source of surfaces) {
      expect(source).toContain('plan="pro"');
      expect(source).not.toContain("Upgrade with Stripe");
    }
  });
});
