import { clientIp } from "@/server/client-ip";
import { rejectCrossSite } from "@/server/http";
import { previewReminderBody } from "@/server/preview-reminder";
import { allowRate } from "@/server/repo";
import { sendReminder, type TwilioChannel } from "@/server/twilio";

export const dynamic = "force-dynamic";

// POST { sessionId, approved, to, body, channel? }
// Sends at most one WhatsApp/SMS reminder per session, and only after a
// person approved it in the UI. See src/server/twilio.ts.
//
// The route is public because the preview has no accounts, so it only sends
// the preview's own text: "body" is what the visitor approved, and a
// different text is refused.
//
// The session cap is keyed by client IP when the platform provides one, so
// rotating the browser-supplied sessionId does not mint extra demo
// messages against the trial balance.
export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const ip = clientIp(request.headers);
  if (!(await allowRate(`reminder:${ip}`, 5, 60_000))) {
    return Response.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as {
    sessionId?: string;
    approved?: boolean;
    to?: string;
    body?: string;
    channel?: TwilioChannel;
  } | null;
  if (
    typeof body?.sessionId !== "string" || !body.sessionId ||
    typeof body.to !== "string" || !body.to ||
    typeof body.body !== "string" || !body.body
  ) {
    return Response.json({ error: "sessionId, to and body are required." }, { status: 400 });
  }
  const text = previewReminderBody();
  if (body.body !== text) {
    return Response.json({ error: "The reminder text changed. Reload the page and approve it again." }, { status: 409 });
  }
  const result = await sendReminder({
    sessionId: ip === "unknown" ? body.sessionId : `ip:${ip}`,
    approved: body.approved === true,
    to: body.to,
    body: text,
    channel: body.channel === "sms" ? "sms" : "whatsapp",
  });
  return Response.json(result, { status: result.ok ? 200 : 422 });
}
