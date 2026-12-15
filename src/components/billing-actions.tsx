"use client";

import { useState } from "react";
import { subscriptionActions } from "@/domain/subscription-actions";
import type { Plan } from "@/domain/types";

export function BillingActions({
  stripeReady,
  hasCustomer,
  plan,
  appearance = "default",
}: {
  stripeReady: boolean;
  hasCustomer: boolean;
  plan: Plan;
  appearance?: "default" | "on-navy";
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const actions = subscriptionActions(plan);
  const manageClass = appearance === "on-navy" ? "btn bg-lime text-navy hover:bg-paper" : "btn-primary";

  async function go(path: string) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(path, { method: "POST" });
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        setError(data.error ?? "Billing is not available yet.");
        setPending(false);
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("Billing is not available yet.");
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      {actions.upgrade ? (
        <button className="btn-primary" type="button" disabled={!stripeReady || pending} onClick={() => void go("/api/billing/checkout")}>
          Upgrade with Stripe test checkout
        </button>
      ) : null}
      {actions.manage ? (
        <button className={manageClass} type="button" disabled={!stripeReady || !hasCustomer || pending} onClick={() => void go("/api/billing/portal")}>
          Manage subscription
        </button>
      ) : null}
      {!actions.manage && hasCustomer ? (
        <button className="btn-ghost" type="button" disabled={!stripeReady || pending} onClick={() => void go("/api/billing/portal")}>
          Open customer portal
        </button>
      ) : null}
      {!stripeReady && actions.upgrade ? <p className="text-sm text-ink/60">Checkout turns on when the Stripe test secret key is set.</p> : null}
      {error ? <p className={`text-sm ${appearance === "on-navy" ? "text-lime" : "text-clay"}`}>{error}</p> : null}
    </div>
  );
}
