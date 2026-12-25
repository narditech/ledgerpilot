import { todayIso } from "@/domain/dates";
import { getOverdueInvoices, materializeSample } from "@/domain/ledger";
import { formatMoney } from "@/domain/money";

/**
 * The only text the public reminder endpoint sends. The page shows it for
 * approval and the server builds it again, so a caller cannot use the demo to
 * send words of their own.
 */
export function previewReminderBody(asOf: string = todayIso()): string {
  const overdue = getOverdueInvoices(materializeSample(asOf), "demo_user", asOf);
  return `LedgerPilot demo reminder: Northwind Studio has ${overdue.count} overdue invoice(s) totalling ${formatMoney(overdue.total_cents)}. This is sample data from the public preview.`;
}
