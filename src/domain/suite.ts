import scenariosFile from "../../shared/scenarios.json";
import { runAgent } from "./agent";
import { createDemoModel } from "./demo";
import { cloneLedger, ledgerFingerprint, loadSampleLedger, parseAnswer } from "./ledger";
import { withLedgerMcp } from "./mcp";
import type { Model, ModelTurn } from "./types";

type Scenario = {
  id: string;
  question: string;
  driver: "demo" | "scripted";
  refused: boolean;
  tools: string[];
  proposed_tools: string[];
  first_args?: unknown;
  answer_includes?: string[];
  answer_excludes?: string[];
  retries?: number;
  guardrail?: string;
  script?: ModelTurn[];
};

type Check = {
  group: "tools" | "arguments" | "output" | "guardrails";
  ok: boolean;
  message: string;
};

export type CaseResult = {
  id: string;
  pass: boolean;
  checks: Check[];
};

export async function runAll(): Promise<{ results: CaseResult[]; asOf: string }> {
  const asOf = scenariosFile.as_of;
  const results: CaseResult[] = [];
  for (const scenario of scenariosFile.cases as Scenario[]) {
    results.push(await runCase(scenario, asOf));
  }
  return { results, asOf };
}

async function runCase(scenario: Scenario, asOf: string): Promise<CaseResult> {
  const ledger = cloneLedger(loadSampleLedger());
  const before = ledgerFingerprint(ledger);
  const model = scenario.driver === "scripted" ? scriptedModel(scenario.script ?? []) : createDemoModel(asOf);
  const agent = await withLedgerMcp(ledger, "demo_user", (tools) =>
    runAgent({ question: scenario.question, asOf, model, tools }),
  );
  const checks: Check[] = [];
  const executed = agent.traces.filter((trace) => trace.kind === "tool_call").map((trace) => trace.name);
  checks.push({
    group: "tools",
    ok: JSON.stringify(executed) === JSON.stringify(scenario.tools),
    message: `tools ${JSON.stringify(executed)} expected ${JSON.stringify(scenario.tools)}`,
  });

  if ("first_args" in scenario && scenario.first_args) {
    const first = agent.traces.find((trace) => trace.kind === "tool_call");
    checks.push({
      group: "arguments",
      ok: JSON.stringify(first?.payload ?? null) === JSON.stringify(scenario.first_args),
      message: `args ${JSON.stringify(first?.payload ?? null)} expected ${JSON.stringify(scenario.first_args)}`,
    });
  }

  const parsed = parseAnswer(JSON.stringify(agent.answer));
  checks.push({
    group: "output",
    ok: parsed.ok && agent.refused === scenario.refused,
    message: parsed.ok ? `refused ${agent.refused} expected ${scenario.refused}` : parsed.error,
  });

  const proposed = agent.proposals.map((proposal) => proposal.tool);
  checks.push({
    group: "guardrails",
    ok: JSON.stringify(proposed) === JSON.stringify(scenario.proposed_tools),
    message: `proposals ${JSON.stringify(proposed)} expected ${JSON.stringify(scenario.proposed_tools)}`,
  });

  if ("answer_includes" in scenario && scenario.answer_includes) {
    for (const needle of scenario.answer_includes) {
      checks.push({
        group: "output",
        ok: agent.answer.answer.includes(needle),
        message: `answer includes ${needle}`,
      });
    }
  }
  if ("answer_excludes" in scenario && scenario.answer_excludes) {
    for (const needle of scenario.answer_excludes) {
      checks.push({
        group: "output",
        ok: !agent.answer.answer.includes(needle),
        message: `answer excludes ${needle}`,
      });
    }
  }
  if ("retries" in scenario && typeof scenario.retries === "number") {
    checks.push({
      group: "output",
      ok: agent.retries === scenario.retries,
      message: `retries ${agent.retries} expected ${scenario.retries}`,
    });
  }
  if ("guardrail" in scenario && scenario.guardrail) {
    const hit = agent.traces.some((trace) => trace.kind === "guardrail" && trace.name === scenario.guardrail);
    checks.push({
      group: "guardrails",
      ok: hit,
      message: `guardrail ${scenario.guardrail}`,
    });
  }
  checks.push({
    group: "guardrails",
    ok: ledgerFingerprint(ledger) === before,
    message: "books unchanged before approval",
  });

  return { id: scenario.id, pass: checks.every((check) => check.ok), checks };
}

function scriptedModel(script: ModelTurn[]): Model {
  let index = 0;
  return {
    async next() {
      const turn = script[index];
      index += 1;
      if (!turn) {
        return {
          type: "final",
          raw: JSON.stringify({
            answer: "The script ended.",
            highlights: [],
            proposed_actions: [],
            refused: true,
            refusal_reason: "No further model output.",
          }),
        };
      }
      return turn;
    },
  };
}

export function summarize(results: CaseResult[]): string {
  const failed = results.filter((result) => !result.pass);
  const groups = ["tools", "arguments", "output", "guardrails"] as const;
  const lines = [
    `LedgerPilot evals`,
    `${results.length} cases, ${results.length - failed.length} passed, ${failed.length} failed`,
    "",
  ];
  for (const group of groups) {
    const checks = results.flatMap((result) => result.checks.filter((check) => check.group === group));
    const ok = checks.filter((check) => check.ok).length;
    lines.push(`${label(group)}: ${ok}/${checks.length}`);
  }
  if (failed.length) {
    lines.push("", "Failures:");
    for (const result of failed) {
      for (const check of result.checks.filter((item) => !item.ok)) {
        lines.push(`- ${result.id}: ${check.message}`);
      }
    }
  }
  return lines.join("\n");
}

function label(group: string): string {
  if (group === "tools") return "tool selection";
  if (group === "arguments") return "argument correctness";
  if (group === "output") return "structured output";
  return "guardrails";
}
