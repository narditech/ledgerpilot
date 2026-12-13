import { runAgent } from "../domain/agent";
import { todayIso } from "../domain/dates";
import { createDemoModel } from "../domain/demo";
import { materializeSample } from "../domain/ledger";
import { withLedgerMcp } from "../domain/mcp";
import type { Answer, Trace } from "../domain/types";
import { HttpError } from "./http";
import { createProviderModel, resolveLlm } from "./llm";
import { consumeRun, loadUserLedger, refundRun, saveRun } from "./repo";

export async function askUser(userId: string, question: string) {
  const cleaned = question.trim();
  if (!cleaned || cleaned.length > 2000) throw new HttpError("Ask a question of 2000 characters or fewer.", 400);
  const asOf = todayIso();
  const mode = resolveLlm();
  const gate = await consumeRun(userId);
  if (!gate.ok) {
    throw new HttpError(`This ${gate.plan} plan includes ${gate.limit} copilot questions this month.`, 402);
  }
  try {
    const ledger = await loadUserLedger(userId);
    const provider = createProviderModel(mode, asOf);
    const model = provider ?? createDemoModel(asOf);
    const result = await withLedgerMcp(ledger, userId, (tools) => runAgent({ question: cleaned, asOf, model, tools }));
    const saved = await saveRun({
      userId,
      question: cleaned,
      mode: mode.mode,
      answer: result.answer,
      traces: result.traces,
    });
    return {
      run_id: saved.runId,
      mode: mode.mode,
      mode_label: mode.label,
      answer: withActionIds(result.answer, saved.actions),
      traces: result.traces,
      usage: { used: gate.used, limit: gate.limit, plan: gate.plan },
    };
  } catch (error) {
    await refundRun(userId);
    if (error instanceof HttpError) throw error;
    const message = error instanceof Error ? error.message : "The copilot failed.";
    throw new HttpError(message.slice(0, 300), 502);
  }
}

export async function askPreview(question: string): Promise<{
  mode: "demo";
  mode_label: string;
  answer: Answer;
  traces: Trace[];
}> {
  const cleaned = question.trim();
  if (!cleaned || cleaned.length > 500) throw new HttpError("Preview questions are limited to 500 characters.", 400);
  const asOf = todayIso();
  const ledger = materializeSample(asOf);
  const result = await withLedgerMcp(ledger, "demo_user", (tools) =>
    runAgent({ question: cleaned, asOf, model: createDemoModel(asOf), tools }),
  );
  return {
    mode: "demo",
    mode_label: "Demo mode",
    answer: result.answer,
    traces: result.traces,
  };
}

function withActionIds(
  answer: Answer,
  actions: { id: string; tool: string; summary: string; args: Record<string, unknown> }[],
): Answer & { actions: { id: string; tool: string; summary: string }[] } {
  return {
    ...answer,
    actions: actions.map((action) => ({ id: action.id, tool: action.tool, summary: action.summary })),
  };
}
