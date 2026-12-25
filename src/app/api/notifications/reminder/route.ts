import { sendReminder, type TwilioChannel } from "@/server/twilio";

// POST { sessionId, approved, to, body, channel? }
// Sends at most one WhatsApp/SMS reminder per session, and only after a
// person approved it in the UI. See src/server/twilio.ts.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    sessionId?: string;
    approved?: boolean;
    to?: string;
    body?: string;
    channel?: TwilioChannel;
  } | null;
  if (!body?.sessionId || !body.to || !body.body) {
    return Response.json({ error: "sessionId, to and body are required." }, { status: 400 });
  }
  const result = await sendReminder({
    sessionId: body.sessionId,
    approved: body.approved === true,
    to: body.to,
    body: body.body,
    channel: body.channel === "sms" ? "sms" : "whatsapp",
  });
  return Response.json(result, { status: result.ok ? 200 : 422 });
}
