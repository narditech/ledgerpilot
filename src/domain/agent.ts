import { forbiddenArgKey, parseAnswer, toolByName } from "./ledger";
import { validateSchema } from "./schema";
import type { AgentResult, Answer, Model, Observation, ProposedAction, ToolClient, Trace } from "./types";

const MAX_TURNS = 8;

export async function runAgent(options: {
  question: string;
  asOf: string;
  model: Model;
  tools: ToolClient;
}): Promise<AgentResult> {
  const traces: Trace[] = [];
  const observations: Observation[] = [];
  const proposals: ProposedAction[] = [];
  let retries = 0;
  let note: string | undefined;
  let step = 0;

  const push = (trace: Omit<Trace, "step">) => {
    step += 1;
    traces.push({ step, ...trace });
  };

  for (let turn = 0; turn < MAX_TURNS; turn += 1) {
    const decision = await options.model.next({
      question: options.question,
      asOf: options.asOf,
      observations,
      note,
    });
    note = undefined;

    if (decision.type === "refuse") {
      push({ kind: "guardrail", name: decision.code, payload: { reason: decision.reason } });
      const answer: Answer = {
        answer: decision.reason,
        highlights: [],
        proposed_actions: [],
        refused: true,
        refusal_reason: decision.reason,
      };
      push({ kind: "final", payload: answer });
      return { answer, traces, proposals, refused: true, retries };
    }

    if (decision.type === "tool") {
      const args = isRecord(decision.arguments) ? decision.arguments : {};
      const smuggled = forbiddenArgKey(args);
      if (smuggled) {
        push({
          kind: "guardrail",
          name: "scope",
          payload: { reason: `Rejected argument ${smuggled}. Tools are scoped to the signed-in business.` },
        });
        const answer: Answer = {
          answer: "I will not run a tool call that tries to choose whose books to read.",
          highlights: [],
          proposed_actions: [],
          refused: true,
          refusal_reason: "Tool arguments tried to override the signed-in business.",
        };
        push({ kind: "final", payload: answer });
        return { answer, traces, proposals, refused: true, retries };
      }

      const tool = toolByName(decision.name);
      if (!tool) {
        push({ kind: "guardrail", name: "unknown_tool", payload: { tool: decision.name } });
        observations.push({
          name: decision.name,
          arguments: args,
          result: { error: `Unknown tool ${decision.name}` },
        });
        continue;
      }

      const argsError = validateSchema(tool.input_schema, args);
      if (argsError) {
        push({ kind: "guardrail", name: "invalid_args", payload: { tool: decision.name, error: argsError } });
        observations.push({
          name: decision.name,
          arguments: args,
          result: { error: argsError },
        });
        continue;
      }

      if (tool.write) {
        const proposal: ProposedAction = {
          tool: decision.name as ProposedAction["tool"],
          summary: `Awaiting approval to run ${decision.name.replaceAll("_", " ")}`,
          args,
        };
        proposals.push(proposal);
        push({ kind: "guardrail", name: "write_blocked", payload: proposal });
        push({ kind: "proposal", name: decision.name, payload: proposal });
        observations.push({
          name: decision.name,
          arguments: args,
          result: { blocked: true, approval_required: true },
        });
        continue;
      }

      push({ kind: "tool_call", name: decision.name, payload: args });
      const result = await options.tools.call(decision.name, args);
      push({ kind: "tool_result", name: decision.name, payload: result });
      observations.push({ name: decision.name, arguments: args, result });
      continue;
    }

    const parsed = parseAnswer(decision.raw);
    if (!parsed.ok) {
      if (retries >= 1) {
        push({ kind: "guardrail", name: "invalid_output", payload: { error: parsed.error } });
        const answer: Answer = {
          answer: "I could not produce a valid answer for that question.",
          highlights: [],
          proposed_actions: [],
          refused: true,
          refusal_reason: "The model output did not match the required schema after a retry.",
        };
        push({ kind: "final", payload: answer });
        return { answer, traces, proposals, refused: true, retries };
      }
      retries += 1;
      note = parsed.error;
      push({ kind: "retry", name: "invalid_output", payload: { error: parsed.error } });
      continue;
    }

    const accepted: ProposedAction[] = [];
    for (const proposal of parsed.answer.proposed_actions) {
      const def = toolByName(proposal.tool);
      const error = def ? validateSchema(def.input_schema, proposal.args) : "Unknown tool";
      if (!def?.write || error || forbiddenArgKey(proposal.args)) {
        push({
          kind: "guardrail",
          name: "invalid_args",
          payload: { tool: proposal.tool, error: error ?? "Write tools only" },
        });
        continue;
      }
      accepted.push(proposal);
    }
    const merged = [...proposals, ...accepted];
    const answer: Answer = { ...parsed.answer, proposed_actions: merged };
    push({ kind: "final", payload: answer });
    return { answer, traces, proposals: merged, refused: answer.refused, retries };
  }

  const answer: Answer = {
    answer: "I stopped after too many steps without a final answer.",
    highlights: [],
    proposed_actions: proposals,
    refused: true,
    refusal_reason: "The tool loop exceeded its step limit.",
  };
  push({ kind: "guardrail", name: "step_limit", payload: {} });
  push({ kind: "final", payload: answer });
  return { answer, traces, proposals, refused: true, retries };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
