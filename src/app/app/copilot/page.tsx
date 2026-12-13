import { CopilotPanel } from "@/components/copilot-panel";
import { requireUser } from "@/server/auth";
import { resolveLlm } from "@/server/llm";
import { getAccount, listRecentRuns } from "@/server/repo";

export const dynamic = "force-dynamic";

export default async function CopilotPage() {
  const user = await requireUser();
  const account = await getAccount(user.id);
  const mode = resolveLlm();
  const runs = await listRecentRuns(user.id);
  return (
    <main className="space-y-6">
      <div>
        <h1 className="font-display text-4xl text-navy">Copilot</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink/70">
          {mode.mode === "demo"
            ? "Demo mode is on because no Anthropic key is configured. Answers come from a deterministic planner over your books, and the label stays visible."
            : `Answers use ${mode.label} with tools on your books. Writes still wait for approval.`}
          {account
            ? ` ${Math.max(0, account.limit - account.agent_runs_used)} of ${account.limit} Claude runs left today on the ${account.plan} plan.`
            : ""}
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink/70">
          Privacy: questions and the book data the tools return are sent to Anthropic, the configured model provider. Use fictional demo data only, not real customer records.
        </p>
      </div>
      <CopilotPanel endpoint="/api/copilot" canApprove />
      {runs.length > 0 ? (
        <section className="panel p-5">
          <h2 className="font-display text-2xl">Recent questions</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {runs.map((run) => (
              <li key={run.id}>
                {run.question} <span className="text-ink/50">({run.mode}, {run.status})</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
