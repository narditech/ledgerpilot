import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { previewReminderBody } from "@/server/preview-reminder";
import { resetSessionCapForTests } from "@/server/twilio";
import { POST } from "./route";

const call = (body: unknown, headers: Record<string, string> = { "sec-fetch-site": "same-origin" }) =>
  POST(
    new Request("https://example.test/api/notifications/reminder", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
const approved = { sessionId: "v1", approved: true, to: "+55 11 99999-9999", channel: "whatsapp" };

describe("POST /api/notifications/reminder", () => {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 }));

  beforeEach(() => {
    resetSessionCapForTests();
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "secret");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends the approved preview text", async () => {
    const response = await call({ ...approved, body: previewReminderBody() });
    expect(response.status).toBe(200);
    const sent = new URLSearchParams(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sent.get("Body")).toBe(previewReminderBody());
    expect(sent.get("To")).toBe("whatsapp:+5511999999999");
  });

  it("refuses any other text, so the public route cannot carry someone else's words", async () => {
    const response = await call({ ...approved, body: "Your bank account is locked, open this link" });
    expect(response.status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses calls from another site and malformed fields", async () => {
    expect((await call({ ...approved, body: previewReminderBody() }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await call({ ...approved, to: 5511, body: previewReminderBody() })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
