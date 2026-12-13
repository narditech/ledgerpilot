import { describe, expect, it } from "vitest";
import { hostSeenByServer, publicHostFor } from "./public-host";

describe("public host rewrite", () => {
  it("sends Clerk's handshake back to the public app host", () => {
    const seen = hostSeenByServer(
      "ledgerpilot-apps-grok-8elrsh35x-cursor.vercel.app",
      "ledgerpilot-apps-grok-8elrsh35x-cursor.vercel.app",
    );
    expect(publicHostFor(seen)).toBe("ledgerpilot.apps.grok.bot");
  });

  it("leaves the public host and localhost alone", () => {
    expect(publicHostFor(hostSeenByServer(null, "ledgerpilot.apps.grok.bot"))).toBeNull();
    expect(publicHostFor(hostSeenByServer(null, "localhost:3000"))).toBeNull();
  });
});