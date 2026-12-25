import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  normalizeNumber,
  resetSessionCapForTests,
  sendReminder,
  twilioConfig,
  whatsappSandboxInfo,
  WHATSAPP_SANDBOX_FROM,
  type TwilioConfig,
} from "./twilio";

const config: TwilioConfig = {
  accountSid: "ACtest",
  authToken: "secret",
  fromNumber: "+13515550100",
  whatsappFrom: WHATSAPP_SANDBOX_FROM,
};
const okFetch = () =>
  vi.fn<typeof fetch>(async () =>
    new Response(JSON.stringify({ sid: "SM123" }), { status: 201 }),
  );

beforeEach(() => resetSessionCapForTests());

describe("twilioConfig", () => {
  it("reads credentials from the environment only", () => {
    expect(twilioConfig({})).toBeNull();
    expect(twilioConfig({ TWILIO_ACCOUNT_SID: "AC1" })).toBeNull();
    expect(
      twilioConfig({ TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM_NUMBER: "+1" }),
    ).toEqual({
      accountSid: "AC1",
      authToken: "t",
      fromNumber: "+1",
      whatsappFrom: WHATSAPP_SANDBOX_FROM,
    });
  });

  it("defaults WhatsApp to the shared sandbox sender and honours overrides", () => {
    expect(WHATSAPP_SANDBOX_FROM).toBe("whatsapp:+14155238886");
    const base = { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t" };
    expect(twilioConfig(base)?.whatsappFrom).toBe("whatsapp:+14155238886");
    expect(twilioConfig({ ...base, TWILIO_WHATSAPP_FROM: "+14155238886" })?.whatsappFrom).toBe(
      "whatsapp:+14155238886",
    );
    expect(twilioConfig({ ...base, TWILIO_WHATSAPP_FROM: "whatsapp:+5511000000000" })?.whatsappFrom).toBe(
      "whatsapp:+5511000000000",
    );
  });

  it("carries the sandbox join code only when configured", () => {
    const base = { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t" };
    expect(twilioConfig(base)).not.toHaveProperty("sandboxJoinCode");
    expect(
      twilioConfig({ ...base, TWILIO_WHATSAPP_SANDBOX_JOIN_CODE: "brave-tiger" })?.sandboxJoinCode,
    ).toBe("brave-tiger");
  });
});

describe("whatsappSandboxInfo", () => {
  it("returns null without a join code, so the UI invents nothing", () => {
    expect(whatsappSandboxInfo({})).toBeNull();
    expect(whatsappSandboxInfo({ TWILIO_WHATSAPP_SANDBOX_JOIN_CODE: "  " })).toBeNull();
  });

  it("builds the join instruction and wa.me link from the configured code", () => {
    expect(whatsappSandboxInfo({ TWILIO_WHATSAPP_SANDBOX_JOIN_CODE: "brave-tiger" })).toEqual({
      sandboxNumber: "+14155238886",
      joinMessage: "join brave-tiger",
      waMeUrl: "https://wa.me/14155238886?text=join%20brave-tiger",
    });
    expect(
      whatsappSandboxInfo({ TWILIO_WHATSAPP_SANDBOX_JOIN_CODE: "join brave-tiger" })?.joinMessage,
    ).toBe("join brave-tiger");
  });
});

describe("sendReminder", () => {
  it("refuses to send without human approval", async () => {
    const fetchImpl = okFetch();
    const r = await sendReminder({ sessionId: "s1", approved: false, to: "+5511999999999", body: "hi", config, fetchImpl });
    expect(r).toMatchObject({ ok: false, code: "not_approved" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends one WhatsApp message per session from the sandbox, then caps", async () => {
    const fetchImpl = okFetch();
    const first = await sendReminder({ sessionId: "s1", approved: true, to: "+5511999999999", body: "Invoice overdue", config, fetchImpl });
    expect(first).toEqual({ ok: true, sid: "SM123", channel: "whatsapp" });
    const sentBody = String(fetchImpl.mock.calls[0]?.[1]?.body);
    // From is the sandbox sender, never the SMS number; both sides carry
    // the whatsapp: prefix Twilio requires.
    expect(sentBody).toContain("From=whatsapp%3A%2B14155238886");
    expect(sentBody).toContain("To=whatsapp%3A%2B5511999999999");
    expect(sentBody).not.toContain("13515550100");
    const second = await sendReminder({ sessionId: "s1", approved: true, to: "+5511999999999", body: "again", config, fetchImpl });
    expect(second).toMatchObject({ ok: false, code: "session_cap" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("sends SMS from TWILIO_FROM_NUMBER without the whatsapp: prefix", async () => {
    const fetchImpl = okFetch();
    const r = await sendReminder({
      sessionId: "s-sms",
      approved: true,
      to: "+5511999999999",
      body: "Invoice overdue",
      channel: "sms",
      config,
      fetchImpl,
    });
    expect(r).toEqual({ ok: true, sid: "SM123", channel: "sms" });
    const sentBody = String(fetchImpl.mock.calls[0]?.[1]?.body);
    expect(sentBody).toContain("From=%2B13515550100");
    expect(sentBody).toContain("To=%2B5511999999999");
    expect(sentBody).not.toContain("whatsapp");
  });

  it("explains when the recipient has not joined the sandbox (63015)", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ code: 63015, message: "Channel Sandbox can only send messages to phone numbers that have joined the Sandbox" }), { status: 400 }),
    );
    const r = await sendReminder({ sessionId: "s2", approved: true, to: "+5511999999999", body: "hi", config, fetchImpl });
    expect(r).toMatchObject({ ok: false, code: "not_joined_sandbox" });
    if (!r.ok) expect(r.error).toMatch(/join/i);
  });

  it("explains trial SMS to an unverified number (21608)", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ code: 21608, message: "The number is unverified" }), { status: 400 }),
    );
    const r = await sendReminder({
      sessionId: "s3",
      approved: true,
      to: "+5511999999999",
      body: "hi",
      channel: "sms",
      config,
      fetchImpl,
    });
    expect(r).toMatchObject({ ok: false, code: "unverified_number" });
    if (!r.ok) expect(r.error).toMatch(/verified/i);
  });

  it("reports an exhausted trial balance with a friendly error", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ code: 20003, message: "Insufficient funds" }), { status: 401 }),
    );
    const r = await sendReminder({ sessionId: "s4", approved: true, to: "+5511999999999", body: "hi", config, fetchImpl });
    expect(r).toMatchObject({ ok: false, code: "trial_exhausted" });
    if (!r.ok) expect(r.error).toMatch(/trial balance/i);
  });

  it("fails cleanly when Twilio is not configured", async () => {
    const r = await sendReminder({ sessionId: "s5", approved: true, to: "+5511999999999", body: "hi", config: null });
    expect(r).toMatchObject({ ok: false, code: "not_configured" });
  });

  it("fails cleanly for SMS without a sender number, WhatsApp still works", async () => {
    const fetchImpl = okFetch();
    const noSms = { ...config, fromNumber: "" };
    const sms = await sendReminder({
      sessionId: "s6",
      approved: true,
      to: "+5511999999999",
      body: "hi",
      channel: "sms",
      config: noSms,
      fetchImpl,
    });
    expect(sms).toMatchObject({ ok: false, code: "not_configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
    const wa = await sendReminder({ sessionId: "s6", approved: true, to: "+5511999999999", body: "hi", config: noSms, fetchImpl });
    expect(wa).toMatchObject({ ok: true, channel: "whatsapp" });
  });

  it("sends once when the same session asks twice at the same moment", async () => {
    const fetchImpl = okFetch();
    const send = () => sendReminder({ sessionId: "s7", approved: true, to: "+5511999999999", body: "hi", config, fetchImpl });
    const results = await Promise.all([send(), send()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("lets a session try again after a failed send", async () => {
    const failing = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ code: 63015 }), { status: 400 }));
    const base = { sessionId: "s8", approved: true, to: "+5511999999999", body: "hi", config };
    expect(await sendReminder({ ...base, fetchImpl: failing })).toMatchObject({ ok: false });
    expect(await sendReminder({ ...base, fetchImpl: okFetch() })).toMatchObject({ ok: true });
  });

  it("accepts a number typed the way the panel suggests and refuses anything else", async () => {
    expect(normalizeNumber("+55 11 99999-9999")).toBe("+5511999999999");
    expect(normalizeNumber("+1 (415) 523-8886")).toBe("+14155238886");
    expect(normalizeNumber("11 99999-9999")).toBeNull();
    const fetchImpl = okFetch();
    const r = await sendReminder({ sessionId: "s9", approved: true, to: "call me", body: "hi", config, fetchImpl });
    expect(r).toMatchObject({ ok: false, code: "invalid_number" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
