import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { dispatchTool, toolContract } from "./ledger";
import type { Ledger, ToolClient } from "./types";

export function createLedgerServer(
  ledger: Ledger,
  userId: string,
  options?: { afterWrite?: () => Promise<void> },
): Server {
  const server = new Server(
    { name: "ledgerpilot", version: "1.0.0" },
    {
      capabilities: { tools: {} },
      instructions:
        "Finance tools for one business. Every call is scoped to that business. Write tools change books and should be used only after a person approves.",
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: toolContract().map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.input_schema,
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    const result = dispatchTool(ledger, userId, request.params.name, args);
    const tool = toolContract().find((item) => item.name === request.params.name);
    if (tool?.write && options?.afterWrite) await options.afterWrite();
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result) }],
    };
  });

  return server;
}

export async function withLedgerMcp<T>(
  ledger: Ledger,
  userId: string,
  fn: (tools: ToolClient) => Promise<T>,
): Promise<T> {
  const server = createLedgerServer(ledger, userId);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "ledgerpilot-agent", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const tools: ToolClient = {
      async call(name, args) {
        const result = (await client.callTool({ name, arguments: args })) as {
          content: { type: string; text?: string }[];
        };
        const block = result.content.find((item) => item.type === "text");
        if (!block || block.type !== "text" || !block.text) throw new Error("Tool returned no text");
        return JSON.parse(block.text) as unknown;
      },
    };
    return await fn(tools);
  } finally {
    await client.close();
    await server.close();
  }
}
