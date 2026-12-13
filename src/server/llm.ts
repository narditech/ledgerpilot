import { toolContract } from "../domain/ledger";
import { MAX_OUTPUT_TOKENS } from "../domain/usage";
import type { Model, ModelContext, ModelTurn } from "../domain/types";

export type LlmMode =
  | { mode: "demo"; label: string }
  | { mode: "anthropic"; label: string; apiKey: string; model: string }
  | { mode: "openai"; label: string; apiKey: string; model: string };

const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";

export function resolveLlm(): LlmMode {
  const provider = (process.env.LLM_PROVIDER || "anthropic").trim().toLowerCase();
  if (provider === "demo") return { mode: "demo", label: "Demo mode" };
  if (provider === "openai") {
    const apiKey = process.env.OPENAI_API_KEY?.trim() || process.env.LLM_API_KEY?.trim() || "";
    if (!apiKey) return { mode: "demo", label: "Demo mode" };
    return {
      mode: "openai",
      label: "OpenAI",
      apiKey,
      model: process.env.LLM_MODEL?.trim() || "gpt-4o-mini",
    };
  }
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() || (provider === "anthropic" ? process.env.LLM_API_KEY?.trim() : "") || "";
  if (!apiKey) return { mode: "demo", label: "Demo mode" };
  return {
    mode: "anthropic",
    label: "Claude",
    apiKey,
    model: process.env.LLM_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL,
  };
}

export function createProviderModel(mode: LlmMode, asOf: string): Model | null {
  if (mode.mode === "anthropic") return createAnthropicModel({ apiKey: mode.apiKey, model: mode.model, asOf });
  if (mode.mode === "openai") return createOpenAIModel({ apiKey: mode.apiKey, model: mode.model, asOf });
  return null;
}

function systemPrompt(asOf: string): string {
  return [
    "You are LedgerPilot, the finance copilot for one small business.",
    "Use tools to read the books. Never invent amounts, invoice numbers, or dates.",
    "Do not pass a user id. The server scopes every tool to the signed-in business.",
    "Do not call categorize_transactions or apply_reconciliation. Those write the books.",
    "When a change is warranted, put it in proposed_actions and leave the books untouched.",
    "Refuse questions that are not about this business's finances.",
    "When you finish calling tools, reply with only a JSON object and no markdown.",
    'Schema: {"answer": string, "highlights": [{"label": string, "value": string}], "proposed_actions": [{"tool": "categorize_transactions" | "apply_reconciliation", "summary": string, "args": object}], "refused": boolean, "refusal_reason": string | null}',
    `The as-of date is ${asOf}.`,
  ].join(" ");
}

function toolsForModel() {
  return toolContract().map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.input_schema,
  }));
}

type ContentBlock = {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  thinking?: string;
  signature?: string;
};

export function createAnthropicModel(options: { apiKey: string; model: string; asOf: string }): Model {
  const messages: { role: string; content: unknown }[] = [];
  const queue: ModelTurn[] = [];
  const ids: string[] = [];
  let started = false;
  let sent = 0;

  return {
    async next(ctx: ModelContext): Promise<ModelTurn> {
      if (queue.length > 0) return queue.shift() as ModelTurn;
      if (!started) {
        messages.push({ role: "user", content: ctx.question });
        started = true;
      }
      const fresh = ctx.observations.slice(sent);
      if (fresh.length > 0) {
        messages.push({
          role: "user",
          content: fresh.map((observation, index) => ({
            type: "tool_result",
            tool_use_id: ids[sent + index],
            content: JSON.stringify(observation.result).slice(0, 4_000),
          })),
        });
        sent = ctx.observations.length;
      }
      if (ctx.note) {
        messages.push({
          role: "user",
          content: `The previous final answer was rejected: ${ctx.note}. Reply with only the JSON object.`,
        });
      }
      const payload = await postAnthropic(options, messages);
      const content = (payload.content ?? []) as ContentBlock[];
      messages.push({ role: "assistant", content });
      const toolUses = content.filter((block) => block.type === "tool_use");
      if (toolUses.length > 0) {
        for (const block of toolUses) {
          ids.push(String(block.id));
          queue.push({
            type: "tool",
            name: String(block.name),
            arguments: block.input ?? {},
          });
        }
        return queue.shift() as ModelTurn;
      }
      const text = content
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("\n")
        .trim();
      return { type: "final", raw: extractJson(text) };
    },
  };
}

async function postAnthropic(
  options: { apiKey: string; model: string; asOf: string },
  messages: { role: string; content: unknown }[],
): Promise<{ content?: ContentBlock[] }> {
  const body: Record<string, unknown> = {
    model: options.model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: systemPrompt(options.asOf),
    tools: toolsForModel(),
    messages,
  };
  if (options.model === "claude-sonnet-5-5") {
    body.thinking = { type: "between_tools" };
    body.output_config = { effort: "medium" };
  }
  let lastError = "Claude request failed";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": options.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) return (await response.json()) as { content?: ContentBlock[] };
    const detail = redact(await response.text(), options.apiKey).slice(0, 300);
    lastError = `Claude request failed (${response.status}). ${detail}`;
    if (response.status !== 429 && response.status < 500) break;
  }
  throw new Error(lastError);
}

export function createOpenAIModel(options: { apiKey: string; model: string; asOf: string }): Model {
  const messages: { role: string; content: string | null; tool_calls?: unknown[]; tool_call_id?: string }[] = [
    { role: "system", content: systemPrompt(options.asOf) },
  ];
  const queue: ModelTurn[] = [];
  const ids: string[] = [];
  let started = false;
  let sent = 0;
  const base = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");

  return {
    async next(ctx): Promise<ModelTurn> {
      if (queue.length > 0) return queue.shift() as ModelTurn;
      if (!started) {
        messages.push({ role: "user", content: ctx.question });
        started = true;
      }
      const fresh = ctx.observations.slice(sent);
      for (const observation of fresh) {
        messages.push({
          role: "tool",
          content: JSON.stringify(observation.result).slice(0, 4_000),
          tool_call_id: ids[sent],
        });
        sent += 1;
      }
      if (ctx.note) messages.push({ role: "user", content: `The previous final answer was rejected: ${ctx.note}` });
      const payload = await postOpenAI(base, options, messages);
      const choice = payload.choices?.[0]?.message;
      messages.push({
        role: "assistant",
        content: choice?.content ?? null,
        tool_calls: choice?.tool_calls,
      });
      const toolCalls = choice?.tool_calls ?? [];
      if (toolCalls.length > 0) {
        for (const call of toolCalls) {
          ids.push(call.id);
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
          } catch {
            args = {};
          }
          queue.push({ type: "tool", name: call.function.name, arguments: args });
        }
        return queue.shift() as ModelTurn;
      }
      return { type: "final", raw: extractJson(choice?.content ?? "") };
    },
  };
}

async function postOpenAI(
  base: string,
  options: { apiKey: string; model: string },
  messages: unknown[],
): Promise<{
  choices?: { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
}> {
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify({
      model: options.model,
      temperature: 0.1,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages,
      tools: toolContract().map((tool) => ({
        type: "function",
        function: { name: tool.name, description: tool.description, parameters: tool.input_schema },
      })),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const detail = redact(await response.text(), options.apiKey).slice(0, 300);
    throw new Error(`Model request failed (${response.status}). ${detail}`);
  }
  return (await response.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
  };
}

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) return fenced[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text;
}

function redact(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join("[redacted]");
}
