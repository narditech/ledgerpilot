// Twilio WhatsApp/SMS reminders, gated by human approval and a hard cap of
// one message per session. Credentials come only from the environment
// (locally .env.local, in CI/hosting from secrets); no secret is ever
// committed. When the trial balance runs out, callers get a friendly error
// instead of a raw Twilio failure.
//
// Channels:
// - SMS sends from TWILIO_FROM_NUMBER (a Twilio number bought on the
//   account). On a trial account Twilio only delivers SMS to numbers
//   verified under Verified Caller IDs, so a random demo visitor will not
//   receive one until the account leaves trial.
// - WhatsApp sends from TWILIO_WHATSAPP_FROM, which defaults to the shared
//   Twilio WhatsApp sandbox sender. A visitor first joins the sandbox by
//   sending "join <code>" to that number (the code is account-specific and
//   comes from TWILIO_WHATSAPP_SANDBOX_JOIN_CODE); only then can this app
//   message them, and the sandbox session expires after three days.

export type TwilioChannel = "whatsapp" | "sms";

/** Shared Twilio WhatsApp sandbox sender (same for every account). */
export const WHATSAPP_SANDBOX_FROM = "whatsapp:+14155238886";

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  /** SMS sender in E.164. Empty when only WhatsApp is configured. */
  fromNumber: string;
  /** WhatsApp sender, always in whatsapp:+E.164 form. */
  whatsappFrom: string;
  /** Account-specific sandbox join code, when configured. */
  sandboxJoinCode?: string;
}

export type SendResult =
  | { ok: true; sid: string; channel: TwilioChannel }
  | {
      ok: false;
      error: string;
      code:
        | "not_approved"
        | "session_cap"
        | "invalid_number"
        | "not_configured"
        | "trial_exhausted"
        | "not_joined_sandbox"
        | "unverified_number"
        | "send_failed";
    };

function whatsappAddress(number: string): string {
  const clean = number.trim();
  return clean.startsWith("whatsapp:") ? clean : `whatsapp:${clean}`;
}

export function twilioConfig(env: Record<string, string | undefined> = process.env): TwilioConfig | null {
  const accountSid = env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = env.TWILIO_AUTH_TOKEN?.trim();
  if (!accountSid || !authToken) return null;
  const whatsappFrom = env.TWILIO_WHATSAPP_FROM?.trim();
  const sandboxJoinCode = env.TWILIO_WHATSAPP_SANDBOX_JOIN_CODE?.trim();
  return {
    accountSid,
    authToken,
    fromNumber: env.TWILIO_FROM_NUMBER?.trim() ?? "",
    whatsappFrom: whatsappFrom ? whatsappAddress(whatsappFrom) : WHATSAPP_SANDBOX_FROM,
    ...(sandboxJoinCode ? { sandboxJoinCode } : {}),
  };
}

export interface WhatsappSandboxInfo {
  /** Sandbox number in E.164, e.g. +14155238886. */
  sandboxNumber: string;
  /** Message the visitor sends to join, e.g. "join brave-tiger". */
  joinMessage: string;
  /** wa.me link that opens WhatsApp with the join message pre-filled. */
  waMeUrl: string;
}

/**
 * Instructions for joining the WhatsApp sandbox, or null when no join code
 * is configured. The code is specific to the Twilio account (Console →
 * Messaging → Try it out → Send a WhatsApp message) and is never invented
 * here: without TWILIO_WHATSAPP_SANDBOX_JOIN_CODE the UI shows no code.
 */
export function whatsappSandboxInfo(
  env: Record<string, string | undefined> = process.env,
): WhatsappSandboxInfo | null {
  const joinCode = env.TWILIO_WHATSAPP_SANDBOX_JOIN_CODE?.trim();
  if (!joinCode) return null;
  const from = env.TWILIO_WHATSAPP_FROM?.trim();
  const sandboxNumber = (from ? whatsappAddress(from) : WHATSAPP_SANDBOX_FROM).replace(/^whatsapp:/, "");
  const joinMessage = joinCode.toLowerCase().startsWith("join ") ? joinCode : `join ${joinCode}`;
  const digits = sandboxNumber.replace(/\D/g, "");
  return {
    sandboxNumber,
    joinMessage,
    waMeUrl: `https://wa.me/${digits}?text=${encodeURIComponent(joinMessage)}`,
  };
}

// One message per session, enforced server-side. In-memory is deliberate for
// the demo: a restart resets the cap, it never raises it within a session.
const sentSessions = new Set<string>();

export function resetSessionCapForTests(): void {
  sentSessions.clear();
}

/** E.164 without the spaces, dashes and parentheses people type, or null. */
export function normalizeNumber(value: string): string | null {
  const clean = value.trim().replace(/^whatsapp:/, "").replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(clean) ? clean : null;
}

function address(channel: TwilioChannel, number: string): string {
  return channel === "whatsapp" ? whatsappAddress(number) : number.trim();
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
    return {
      ok: false,
      code: "not_configured",
      error: "Twilio is not configured (set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN).",
    };
  }
  const from = channel === "whatsapp" ? config.whatsappFrom : config.fromNumber;
  if (!from) {
    return {
      ok: false,
      code: "not_configured",
      error: "SMS is not configured (set TWILIO_FROM_NUMBER to a Twilio number on the account).",
    };
  }
  const to = normalizeNumber(opts.to);
  if (!to) {
    return {
      ok: false,
      code: "invalid_number",
      error: "Enter the number in international format, starting with + and the country code.",
    };
  }
  // Claim the session before the request leaves: two clicks at the same
  // moment would otherwise both pass the check above. A failed send gives
  // the claim back.
  sentSessions.add(opts.sessionId);
  const result = await deliver({ ...opts, to, channel, config, from });
  if (!result.ok) sentSessions.delete(opts.sessionId);
  return result;
}

async function deliver(opts: {
  to: string;
  from: string;
  body: string;
  channel: TwilioChannel;
  config: TwilioConfig;
  fetchImpl?: typeof fetch;
}): Promise<SendResult> {
  const { channel, config, from } = opts;
  const doFetch = opts.fetchImpl ?? fetch;
  const form = new URLSearchParams({
    From: address(channel, from),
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
    // 63015: the recipient has not joined this account's WhatsApp sandbox
    // (or the three-day sandbox session expired).
    if (data.code === 63015) {
      return {
        ok: false,
        code: "not_joined_sandbox",
        error:
          "That number has not joined the WhatsApp sandbox yet, so nothing was sent. " +
          "Send the join message to the sandbox number first, then try again.",
      };
    }
    // 21608: trial accounts can only SMS numbers in Verified Caller IDs.
    if (data.code === 21608) {
      return {
        ok: false,
        code: "unverified_number",
        error:
          "This is a Twilio trial account, so SMS only reaches numbers verified on the account. " +
          "Use the WhatsApp sandbox option instead, or upgrade the Twilio account.",
      };
    }
    // 20003: authentication/balance problems on trial accounts; Twilio also
    // phrases an empty trial balance as insufficient funds in the message.
    if (data.code === 20003 || /insufficient|balance|trial/i.test(data.message ?? "")) {
      return { ok: false, code: "trial_exhausted", error: TRIAL_EXHAUSTED };
    }
    return { ok: false, code: "send_failed", error: "Twilio rejected the message. No message was sent." };
  }
  return { ok: true, sid: data.sid, channel };
}
