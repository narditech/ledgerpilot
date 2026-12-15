import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALREADY_PRO_ERROR, checkoutBlockForUser, handleStripeEvent, planForStatus } from "./billing";
import { ensureUser } from "./repo";

describe("checkout guard", () => {
  it("refuses a second checkout for active and trialing Pro, and allows it after the subscription ends", async () => {
    expect(planForStatus("active")).toBe("pro");
    expect(planForStatus("trialing")).toBe("pro");
    expect(planForStatus("canceled")).toBe("free");

    const userId = "user_checkout_guard";
    await ensureUser(userId, "guard@example.com", "Guard");
    expect(await checkoutBlockForUser(userId)).toBeNull();

    await handleStripeEvent({
      id: "evt_guard_checkout",
      type: "checkout.session.completed",
      data: { object: { client_reference_id: userId, customer: "cus_guard", subscription: "sub_guard" } },
    });
    expect(await checkoutBlockForUser(userId)).toBe(ALREADY_PRO_ERROR);

    await handleStripeEvent({
      id: "evt_guard_trial",
      type: "customer.subscription.updated",
      data: { object: { customer: "cus_guard", id: "sub_guard", status: "trialing" } },
    });
    expect(await checkoutBlockForUser(userId)).toBe(ALREADY_PRO_ERROR);

    await handleStripeEvent({
      id: "evt_guard_active",
      type: "customer.subscription.updated",
      data: { object: { customer: "cus_guard", id: "sub_guard", status: "active" } },
    });
    expect(await checkoutBlockForUser(userId)).toBe(ALREADY_PRO_ERROR);

    await handleStripeEvent({
      id: "evt_guard_deleted",
      type: "customer.subscription.deleted",
      data: { object: { customer: "cus_guard", id: "sub_guard", status: "canceled" } },
    });
    expect(await checkoutBlockForUser(userId)).toBeNull();
  });

  it("checks the plan before creating a Checkout Session", () => {
    const source = readFileSync("src/app/api/billing/checkout/route.ts", "utf8");
    const blockAt = source.indexOf("checkoutBlockForUser");
    const createAt = source.indexOf("createCheckout");
    expect(blockAt).toBeGreaterThan(-1);
    expect(createAt).toBeGreaterThan(blockAt);
    expect(source).toContain("status: 409");
  });
});
