import { isIsoDate } from "@/domain/dates";
import { parseCsv } from "@/domain/csv";
import { dollarsToCents } from "@/domain/money";
import { requireUser } from "@/server/auth";
import { jsonError, rejectCrossSite } from "@/server/http";
import { categoryIdByName, insertTransaction } from "@/server/repo";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  try {
    const user = await requireUser();
    const body = (await req.json()) as {
      posted_on?: string;
      description?: string;
      amount?: string;
      category_id?: string | null;
      csv?: string;
    };
    if (typeof body.csv === "string") {
      const parsed = parseCsv(body.csv);
      if (parsed.error) return Response.json({ error: parsed.error }, { status: 400 });
      for (const row of parsed.rows) {
        const categoryId = row.category ? await categoryIdByName(user.id, row.category) : null;
        await insertTransaction({
          userId: user.id,
          postedOn: row.posted_on,
          description: row.description.slice(0, 200),
          amountCents: row.amount_cents,
          categoryId,
          source: "csv",
        });
      }
      return Response.json({ imported: parsed.rows.length });
    }
    const amount = dollarsToCents(body.amount ?? "");
    const description = body.description?.trim() ?? "";
    if (!body.posted_on || !isIsoDate(body.posted_on) || !description || amount === null) {
      return Response.json({ error: "Enter a date, description, and amount." }, { status: 400 });
    }
    await insertTransaction({
      userId: user.id,
      postedOn: body.posted_on,
      description: description.slice(0, 200),
      amountCents: amount,
      categoryId: body.category_id || null,
      source: "manual",
    });
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
