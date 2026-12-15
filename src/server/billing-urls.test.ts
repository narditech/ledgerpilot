import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_BASE_URL, stripeBillingUrls } from "./public-host";

const PINNED = "https://ledgerpilot.apps.grok.bot";

describe("stripe billing urls", () => {
  it("builds checkout and portal redirects only from the pinned app address", () => {
    expect(APP_BASE_URL).toBe(PINNED);
    expect(stripeBillingUrls()).toEqual({
      successUrl: `${PINNED}/app/billing?status=success`,
      cancelUrl: `${PINNED}/app/billing?status=cancel`,
      portalReturnUrl: `${PINNED}/app/billing`,
    });
  });

  it("ignores Origin, Host, and X-Forwarded-* headers", () => {
    const hostile = new Request("http://evil.example/api/billing/checkout", {
      headers: {
        origin: "javascript:alert(1)",
        host: "evil.example",
        "x-forwarded-host": "evil.example, ledgerpilot.apps.grok.bot",
        "x-forwarded-proto": "http",
        "x-forwarded-for": "203.0.113.9",
      },
    });
    const urls = stripeBillingUrls(hostile.headers);
    const blob = JSON.stringify(urls);
    expect(blob).not.toContain(hostile.headers.get("origin"));
    expect(blob).not.toContain("evil.example");
    expect(blob).not.toContain("javascript:");
    expect(blob).not.toContain("203.0.113.9");
    for (const url of Object.values(urls)) {
      expect(new URL(url).origin).toBe(PINNED);
      expect(url.startsWith(`${PINNED}/`)).toBe(true);
    }
  });

  it("does not derive those URLs from the request in checkout, the portal, or billing", () => {
    const billing = readFileSync("src/server/billing.ts", "utf8");
    const routes = [
      "src/app/api/billing/checkout/route.ts",
      "src/app/api/billing/portal/route.ts",
      "src/server/http.ts",
    ]
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    expect(billing + routes).not.toMatch(/publicOrigin/);
    expect(billing).toContain("stripeBillingUrls()");
    expect(billing).not.toMatch(/headers\.get\(\s*["'](?:origin|host|x-forwarded-[^"']+)["']/i);
    expect(billing).not.toMatch(/success_url:\s*`\$\{/);
    expect(billing).not.toMatch(/cancel_url:\s*`\$\{/);
    expect(billing).not.toMatch(/return_url:\s*`\$\{/);
    expect(routes).not.toMatch(/publicOrigin|stripeBillingUrls|APP_BASE_URL/);
  });
});
