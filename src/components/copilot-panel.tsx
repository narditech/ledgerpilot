"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Answer, Trace } from "@/domain/types";

const chips = [
  "Which invoices are overdue?",
  "Categorize last month's uncategorized expenses",
  "Reconcile these bank lines against invoices",
  "How much did we spend last month?",
];

type Action = { id: string; tool: string; summary: string };

type Payload = {
  mode_label: string;
  answer: Answer & { actions?: Action[] };
  traces: Trace[];
  usage?: { remaining: number; limit: number };
  error?: string;
};

export function CopilotPanel({ endpoint, canApprove }: { endpoint: string; canApprove: boolean }) {
  const router = useRouter();
  const [question, setQuestion] = useState(chips[0]);
  const [pending, setPending] = useState(false);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function ask(text: string) {
    setPending(true);
    setNote(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const data = (await response.json()) as Payload;
      if (!response.ok) {
        setNote(data.error ?? "The copilot could not answer.");
        return;
      }
      setPayload(data);
    } catch {
      setNote("The copilot could not answer.");
    } finally {
      setPending(false);
    }
  }

  async function review(id: string, decision: "approved" | "rejected") {
    setPending(true);
    setNote(null);
    try {
      const response = await fetch("/api/copilot/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, decision }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setNote(data.error ?? "Could not update that proposal.");
        return;
      }
      setNote(decision === "approved" ? "Approved and written to your books." : "Proposal dismissed.");
      router.refresh();
    } catch {
      setNote("Could not update that proposal.");
    } finally {
      setPending(false);
    }
  }

  const actions = payload?.answer.actions ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <div className="panel p-5">
        <p className="text-xs uppercase tracking-[0.16em] text-ink/50">Ask the copilot</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {chips.map((chip) => (
            <button key={chip} className="btn-ghost" type="button" onClick={() => setQuestion(chip)}>
              {chip}
            </button>
          ))}
        </div>
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ask(question);
          }}
        >
          <label className="block text-sm font-medium" htmlFor="question">
            Question
          </label>
          <textarea
            id="question"
            className="field min-h-28"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <button className="btn-primary" type="submit" disabled={pending}>
            {pending ? "Working" : "Ask"}
          </button>
        </form>
        {note ? <p className="mt-4 text-sm text-clay">{note}</p> : null}
        {payload ? (
          <div className="mt-6 space-y-4">
            <p className="text-xs uppercase tracking-[0.16em] text-moss">{payload.mode_label}</p>
            {payload.usage ? (
              <p className="text-sm text-ink/60">{payload.usage.remaining} of {payload.usage.limit} Claude runs left today.</p>
            ) : null}
            <p className="text-lg leading-relaxed">{payload.answer.answer}</p>
            {payload.answer.highlights.length > 0 ? (
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {payload.answer.highlights.map((item) => (
                  <div key={item.label} className="rounded-2xl bg-paper px-3 py-2">
                    <dt className="text-xs text-ink/50">{item.label}</dt>
                    <dd className="font-medium">{item.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {payload.answer.proposed_actions.length > 0 ? (
              <div className="space-y-3">
                <h3 className="font-medium">Waiting for approval</h3>
                {payload.answer.proposed_actions.map((proposal, index) => {
                  const saved = actions[index];
                  return (
                    <div key={`${proposal.tool}-${index}`} className="rounded-2xl border border-line p-3">
                      <p className="text-sm">{proposal.summary}</p>
                      <p className="mt-1 text-xs text-ink/50">{proposal.tool.replaceAll("_", " ")}</p>
                      {canApprove && saved ? (
                        <div className="mt-3 flex gap-2">
                          <button className="btn-primary" type="button" disabled={pending} onClick={() => void review(saved.id, "approved")}>
                            Approve
                          </button>
                          <button className="btn-ghost" type="button" disabled={pending} onClick={() => void review(saved.id, "rejected")}>
                            Dismiss
                          </button>
                        </div>
                      ) : (
                        <p className="mt-3 text-sm text-ink/60">Sign in to approve writes against your own books. This preview does not change anything.</p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="panel p-5">
        <p className="text-xs uppercase tracking-[0.16em] text-ink/50">Tool trace</p>
        {payload ? (
          <ol className="mt-4 space-y-3">
            {payload.traces.map((trace) => (
              <li key={trace.step} className="rounded-2xl bg-paper p-3">
                <div className="flex items-center justify-between gap-3 text-xs uppercase tracking-wide text-ink/50">
                  <span>
                    {trace.step}. {trace.kind}
                    {trace.name ? ` / ${trace.name}` : ""}
                  </span>
                </div>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-xs leading-relaxed">
                  {JSON.stringify(trace.payload, null, 2)}
                </pre>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-ink/60">
            Every answer lists the tools it called, the arguments, guardrail decisions, and retries. Writes stay proposals until you approve them.
          </p>
        )}
      </div>
    </div>
  );
}
