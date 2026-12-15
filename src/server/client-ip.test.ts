import { describe, expect, it } from "vitest";
import { clientIp, rightmostIp } from "./client-ip";

describe("client ip", () => {
  it("uses the rightmost forwarded hop, not the client-supplied first entry", () => {
    expect(rightmostIp("1.2.3.4, 203.0.113.9")).toBe("203.0.113.9");
    expect(rightmostIp("9.9.9.9")).toBe("9.9.9.9");
  });

  it("prefers the platform header over a spoofed x-forwarded-for list", () => {
    const headers = new Headers({
      "x-forwarded-for": "1.1.1.1, 2.2.2.2",
      "x-vercel-forwarded-for": "8.8.8.8, 203.0.113.10",
    });
    expect(clientIp(headers)).toBe("203.0.113.10");
  });

  it("falls back to the rightmost x-forwarded-for hop when no platform header is set", () => {
    const headers = new Headers({ "x-forwarded-for": "198.51.100.4, 203.0.113.50" });
    expect(clientIp(headers)).toBe("203.0.113.50");
  });
});
