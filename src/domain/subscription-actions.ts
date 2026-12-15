import type { Plan } from "./types";

/** Active and trialing subscriptions are stored as Pro. Those accounts cannot start checkout again. */
export function subscriptionActions(plan: Plan): { upgrade: boolean; manage: boolean } {
  if (plan === "pro") return { upgrade: false, manage: true };
  return { upgrade: true, manage: false };
}
