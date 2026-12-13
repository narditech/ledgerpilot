"use client";

import { useState } from "react";

export function BillingActions({ stripeReady, hasCustomer }: { stripeReady: boolean; hasCustomer: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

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
      <button className="btn-primary" type="button" disabled={!stripeReady || pending} onClick={() => void go("/api/billing/checkout")}>
        Upgrade with Stripe test checkout
      </button>
      <button className="btn-ghost" type="button" disabled={!stripeReady || !hasCustomer || pending} onClick={() => void go("/api/billing/portal")}>
        Open customer portal
      </button>
      {!stripeReady ? <p className="text-sm text-ink/60">Checkout turns on when the Stripe test secret key is set.</p> : null}
      {error ? <p className="text-sm text-clay">{error}</p> : null}
    </div>
  );
}
