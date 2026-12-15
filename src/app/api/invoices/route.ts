import { isIsoDate } from "@/domain/dates";
import { dollarsToCents } from "@/domain/money";
import { requireUser } from "@/server/auth";
import { jsonError, rejectCrossSite } from "@/server/http";
import { allowUserWrite, insertInvoice } from "@/server/repo";

export const dynamic = "force-dynamic";

const statuses = new Set(["draft", "open", "paid", "void"]);

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    const user = await requireUser();
    if (!(await allowUserWrite(user.id, "invoices"))) {
      return Response.json({ error: "Too many invoices. Try again in a minute." }, { status: 429 });
    }
    const body = (await req.json()) as {
      number?: string;
      customer_name?: string;
      issued_on?: string;
      due_on?: string;
      amount?: string;
      status?: string;
    };
    const amount = dollarsToCents(body.amount ?? "");
    const number = body.number?.trim() ?? "";
    const customer = body.customer_name?.trim() ?? "";
    const status = body.status ?? "open";
    if (!number || !customer || !body.issued_on || !body.due_on || !isIsoDate(body.issued_on) || !isIsoDate(body.due_on) || amount === null || amount <= 0 || !statuses.has(status)) {
      return Response.json({ error: "Enter an invoice number, customer, dates, and a positive amount." }, { status: 400 });
    }
    await insertInvoice({
      userId: user.id,
      number: number.slice(0, 40),
      customerName: customer.slice(0, 120),
      issuedOn: body.issued_on,
      dueOn: body.due_on,
      amountCents: amount,
      status: status as "draft" | "open" | "paid" | "void",
    });
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
