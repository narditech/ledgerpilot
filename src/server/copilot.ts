import { runAgent } from "../domain/agent";
import { todayIso } from "../domain/dates";
import { createDemoModel } from "../domain/demo";
import { materializeSample } from "../domain/ledger";
import { screenQuestion } from "../domain/screen";
import { withLedgerMcp } from "../domain/mcp";
import type { Answer, Trace } from "../domain/types";
import { ASSISTANT_BREAK_MESSAGE, MAX_OUTPUT_TOKENS, selectCopilotMode } from "../domain/usage";
import { HttpError } from "./http";
import { createProviderModel, resolveLlm, type LlmMode } from "./llm";
import { consumeRun, getAccount, loadUserLedger, refundRun, releaseClaudeTokens, reserveClaudeTokens, saveRun } from "./repo";

export async function askUser(userId: string, question: string) {
  const cleaned = question.trim();
  if (!cleaned || cleaned.length > 2000) throw new HttpError("Ask a question of 2000 characters or fewer.", 400);
  const asOf = todayIso();
  const screened = screenQuestion(cleaned, asOf);
  if (!screened.ok) {
    const account = await getAccount(userId);
    const remaining = account ? Math.max(0, account.limit - account.agent_runs_used) : 0;
    return {
      run_id: "",
      mode: "demo",
      mode_label: "Demo mode",
      answer: {
        answer: screened.reason,
        highlights: [],
        proposed_actions: [],
        refused: true,
        refusal_reason: screened.reason,
      },
      traces: [{ step: 1, kind: "guardrail" as const, name: screened.code, payload: { reason: screened.reason } }],
      usage: {
        used: account?.agent_runs_used ?? 0,
        limit: account?.limit ?? 0,
        plan: account?.plan ?? "free",
        remaining,
      },
    };
  }
  const configured = resolveLlm();
  const account = await getAccount(userId);
  const remaining = account ? Math.max(0, account.limit - account.agent_runs_used) : 0;
  const choice = selectCopilotMode({
    signedIn: true,
    providerConfigured: configured.mode !== "demo",
    withinUserCap: remaining > 0,
    withinBudget: true,
  });
  let active: LlmMode = configured.mode === "demo" ? configured : { mode: "demo", label: "Demo mode" };
  let label = active.label;
  let charged = false;
  let budgetHeld = false;
  if (choice === "provider" && configured.mode !== "demo") {
    const reserved = await reserveClaudeTokens(userId, MAX_OUTPUT_TOKENS);
    if (reserved === "global") {
      return {
        run_id: "",
        mode: "demo",
        mode_label: ASSISTANT_BREAK_MESSAGE,
        answer: {
          answer: ASSISTANT_BREAK_MESSAGE,
          highlights: [],
          proposed_actions: [],
          refused: false,
          refusal_reason: null,
        },
        traces: [],
        usage: {
          used: account?.agent_runs_used ?? 0,
          limit: account?.limit ?? 0,
          plan: account?.plan ?? "free",
          remaining,
        },
      };
    }
    if (reserved !== "ok") {
      label = "Demo mode. Your daily model budget is used up.";
    } else {
      budgetHeld = true;
      const gate = await consumeRun(userId);
      if (!gate.ok) {
        await releaseClaudeTokens(userId, MAX_OUTPUT_TOKENS);
        budgetHeld = false;
        label = "Demo mode. Daily Claude runs are used up.";
      } else {
        charged = true;
        active = configured;
        label = configured.label;
      }
    }
  } else if (configured.mode !== "demo" && remaining <= 0) {
    label = "Demo mode. Daily Claude runs are used up.";
  }
  try {
    const ledger = await loadUserLedger(userId);
    const provider = active.mode === "demo" ? null : createProviderModel(active, asOf);
    const model = provider ?? createDemoModel(asOf);
    const result = await withLedgerMcp(ledger, userId, (tools) => runAgent({ question: cleaned, asOf, model, tools }));
    const saved = await saveRun({
      userId,
      question: cleaned,
      mode: active.mode,
      answer: result.answer,
      traces: result.traces,
    });
    const after = await getAccount(userId);
    return {
      run_id: saved.runId,
      mode: active.mode,
      mode_label: label,
      answer: withActionIds(result.answer, saved.actions),
      traces: result.traces,
      usage: {
        used: after?.agent_runs_used ?? account?.agent_runs_used ?? 0,
        limit: after?.limit ?? account?.limit ?? 0,
        plan: after?.plan ?? account?.plan ?? "free",
        remaining: after ? Math.max(0, after.limit - after.agent_runs_used) : remaining,
      },
    };
  } catch (error) {
    if (charged) await refundRun(userId);
    if (budgetHeld) await releaseClaudeTokens(userId, MAX_OUTPUT_TOKENS);
    if (error instanceof HttpError) throw error;
    throw new HttpError("The copilot failed.", 502);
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
