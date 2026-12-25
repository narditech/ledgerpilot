import { describe, expect, it } from "vitest";
import { isPublicPath } from "./public-paths";

describe("isPublicPath", () => {
  it("lets a visitor without an account use everything the preview page calls", () => {
    expect(isPublicPath("/preview")).toBe(true);
    expect(isPublicPath("/api/preview/ask")).toBe(true);
    expect(isPublicPath("/api/notifications/reminder")).toBe(true);
  });

  it("keeps the books and the billing routes behind sign-in", () => {
    for (const path of ["/app", "/api/copilot", "/api/transactions", "/api/invoices", "/api/billing/checkout", "/api/notifications", "/api/notifications/reminder/x"]) {
      expect(isPublicPath(path)).toBe(false);
    }
  });
});
