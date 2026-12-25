// Twilio WhatsApp/SMS reminders, gated by human approval and a hard cap of
// one message per session. Credentials come only from the environment
// (locally .env.local, in CI/hosting from GitHub Actions secrets); no secret
// is ever committed. When the trial balance runs out, callers get a friendly
// error instead of a raw Twilio failure.

export type TwilioChannel = "whatsapp" | "sms";

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  fromNumber: string;
}

export type SendResult =
  | { ok: true; sid: string; channel: TwilioChannel }
  | { ok: false; error: string; code: "not_approved" | "session_cap" | "not_configured" | "trial_exhausted" | "send_failed" };

export function twilioConfig(env: Record<string, string | undefined> = process.env): TwilioConfig | null {
  const accountSid = env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = env.TWILIO_AUTH_TOKEN?.trim();
  const fromNumber = env.TWILIO_FROM_NUMBER?.trim();
  if (!accountSid || !authToken || !fromNumber) return null;
  return { accountSid, authToken, fromNumber };
}

// One message per session, enforced server-side. In-memory is deliberate for
// the demo: a restart resets the cap, it never raises it within a session.
const sentSessions = new Set<string>();

export function resetSessionCapForTests(): void {
  sentSessions.clear();
}

function address(channel: TwilioChannel, number: string): string {
  const clean = number.trim();
  return channel === "whatsapp" && !clean.startsWith("whatsapp:") ? `whatsapp:${clean}` : clean;
}

const TRIAL_EXHAUSTED =
  "The Twilio trial balance for this demo is exhausted, so no message was sent. " +
  "Add funds or upgrade the Twilio account to keep sending reminders.";

export async function sendReminder(opts: {
  sessionId: string;
  approved: boolean;
  to: string;
  body: string;
  channel?: TwilioChannel;
  config?: TwilioConfig | null;
  fetchImpl?: typeof fetch;
}): Promise<SendResult> {
  const channel = opts.channel ?? "whatsapp";
  if (!opts.approved) {
    return { ok: false, code: "not_approved", error: "A person must approve this message before it is sent." };
  }
  if (sentSessions.has(opts.sessionId)) {
    return { ok: false, code: "session_cap", error: "This session already sent its one demo message." };
  }
  const config = opts.config === undefined ? twilioConfig() : opts.config;
  if (!config) {
    return { ok: false, code: "not_configured", error: "Twilio is not configured (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER)." };
  }
  const doFetch = opts.fetchImpl ?? fetch;
  const form = new URLSearchParams({
    From: address(channel, config.fromNumber),
    To: address(channel, opts.to),
    Body: opts.body,
  });
  let response: Response;
  try {
    response = await doFetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: "Basic " + Buffer.from(`${config.accountSid}:${config.authToken}`).toString("base64"),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      },
    );
  } catch {
    return { ok: false, code: "send_failed", error: "Could not reach Twilio. No message was sent." };
  }
  const data = (await response.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string };
  if (!response.ok || !data.sid) {
    // 20003: authentication/balance problems on trial accounts; Twilio also
    // phrases an empty trial balance as insufficient funds in the message.
    if (data.code === 20003 || /insufficient|balance|trial/i.test(data.message ?? "")) {
      return { ok: false, code: "trial_exhausted", error: TRIAL_EXHAUSTED };
    }
    return { ok: false, code: "send_failed", error: "Twilio rejected the message. No message was sent." };
  }
  sentSessions.add(opts.sessionId);
  return { ok: true, sid: data.sid, channel };
}
