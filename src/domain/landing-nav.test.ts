import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { landingHeaderAccount, landingHeroAccount } from "./landing-nav";

describe("landing account links", () => {
  it("shows Sign in and Create an account when the visitor is signed out", () => {
    expect(landingHeaderAccount({ clerk: true, signedIn: false })).toBe("sign-in");
    expect(landingHeroAccount({ clerk: true, signedIn: false })).toBe("sign-up");
  });

  it("replaces both with Dashboard when the visitor is signed in", () => {
    expect(landingHeaderAccount({ clerk: true, signedIn: true })).toBe("dashboard");
    expect(landingHeroAccount({ clerk: true, signedIn: true })).toBe("dashboard");
  });

  it("does not offer account links before Clerk is configured", () => {
    expect(landingHeaderAccount({ clerk: false, signedIn: false })).toBe("waiting");
    expect(landingHeroAccount({ clerk: false, signedIn: false })).toBe("none");
  });

  it("uses those choices in the landing header and hero", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toContain("landingHeaderAccount");
    expect(page).toContain("landingHeroAccount");
    expect(page).toContain('href="/app"');
    expect(page).toContain("Dashboard");
    const header = page.slice(page.indexOf("<header"), page.indexOf("</header>"));
    const hero = page.slice(page.indexOf("<section"), page.indexOf("</section>"));
    expect(header).toContain('headerAccount === "dashboard"');
    expect(header).toContain('headerAccount === "sign-in"');
    expect(header).not.toContain("/sign-up");
    expect(hero).toContain('heroAccount === "dashboard"');
    expect(hero).toContain('heroAccount === "sign-up"');
    expect(hero).not.toContain("/sign-in");
  });
});
