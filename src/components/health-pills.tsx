"use client";

import { useEffect, useState } from "react";

type Health = {
  clerk: boolean;
  stripe: boolean;
  llm: string;
  llm_label: string;
};

export function HealthPills() {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    fetch("/api/health")
      .then((response) => response.json())
      .then((data: Health) => setHealth(data))
      .catch(() => setHealth(null));
  }, []);
  if (!health) return null;
  return (
    <div className="flex flex-wrap gap-2 text-xs">
      <Pill ok={health.clerk} label={health.clerk ? "Clerk ready" : "Clerk keys needed"} />
      <Pill ok={health.stripe} label={health.stripe ? "Stripe test mode" : "Stripe keys needed"} />
      <Pill ok={health.llm !== "demo"} label={health.llm === "demo" ? "Copilot demo mode" : health.llm_label} />
    </div>
  );
}

function Pill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`rounded-full px-3 py-1 ${ok ? "bg-moss/10 text-moss" : "bg-white text-ink/70"}`}>{label}</span>
  );
}
