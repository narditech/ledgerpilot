import { mkdir, readFile, writeFile } from "node:fs/promises";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { cloneLedger, loadSampleLedger } from "../domain/ledger";
import { createLedgerServer } from "../domain/mcp";
import type { Ledger } from "../domain/types";

async function main() {
  const userId = process.env.LEDGERPILOT_USER_ID?.trim() || "demo_user";
  const ledger = await loadLedger();
  const server = createLedgerServer(ledger, userId, {
    afterWrite: async () => {
      await mkdir("data", { recursive: true });
      await writeFile("data/local-ledger.json", JSON.stringify(ledger, null, 2));
    },
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

async function loadLedger(): Promise<Ledger> {
  if (process.env.DATABASE_URL?.trim()) {
    const userId = process.env.LEDGERPILOT_USER_ID?.trim() || "demo_user";
    const { loadUserLedger } = await import("../server/repo");
    const loaded = await loadUserLedger(userId);
    if (loaded.transactions.length > 0 || loaded.invoices.length > 0) return loaded;
  }
  try {
    const raw = await readFile("data/local-ledger.json", "utf8");
    return JSON.parse(raw) as Ledger;
  } catch {
    return cloneLedger(loadSampleLedger());
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "MCP server failed";
  console.error(message);
  process.exit(1);
});
