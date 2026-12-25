import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetSessionCapForTests, sendReminder, twilioConfig } from "./twilio";

const config = { accountSid: "ACtest", authToken: "secret", fromNumber: "+14155238886" };
const okFetch = () =>
  vi.fn<typeof fetch>(async () =>
    new Response(JSON.stringify({ sid: "SM123" }), { status: 201 }),
  );

beforeEach(() => resetSessionCapForTests());

describe("twilioConfig", () => {
  it("reads credentials from the environment only", () => {
    expect(twilioConfig({})).toBeNull();
    expect(
      twilioConfig({ TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM_NUMBER: "+1" }),
    ).toEqual({ accountSid: "AC1", authToken: "t", fromNumber: "+1" });
  });
});

describe("sendReminder", () => {
  it("refuses to send without human approval", async () => {
    const fetchImpl = okFetch();
    const r = await sendReminder({ sessionId: "s1", approved: false, to: "+5511999999999", body: "hi", config, fetchImpl });
    expect(r).toMatchObject({ ok: false, code: "not_approved" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends one WhatsApp message per session, then caps", async () => {
    const fetchImpl = okFetch();
    const first = await sendReminder({ sessionId: "s1", approved: true, to: "+5511999999999", body: "Invoice overdue", config, fetchImpl });
    expect(first).toEqual({ ok: true, sid: "SM123", channel: "whatsapp" });
    const sentBody = String(fetchImpl.mock.calls[0]?.[1]?.body);
    expect(sentBody).toContain("whatsapp%3A%2B14155238886");
    expect(sentBody).toContain("whatsapp%3A%2B5511999999999");
    const second = await sendReminder({ sessionId: "s1", approved: true, to: "+5511999999999", body: "again", config, fetchImpl });
    expect(second).toMatchObject({ ok: false, code: "session_cap" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reports an exhausted trial balance with a friendly error", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ code: 20003, message: "Insufficient funds" }), { status: 401 }),
    );
    const r = await sendReminder({ sessionId: "s2", approved: true, to: "+5511999999999", body: "hi", config, fetchImpl });
    expect(r).toMatchObject({ ok: false, code: "trial_exhausted" });
    if (!r.ok) expect(r.error).toMatch(/trial balance/i);
  });

  it("fails cleanly when Twilio is not configured", async () => {
    const r = await sendReminder({ sessionId: "s3", approved: true, to: "+5511999999999", body: "hi", config: null });
    expect(r).toMatchObject({ ok: false, code: "not_configured" });
  });
});
