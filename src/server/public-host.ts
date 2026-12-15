export const PUBLIC_APP_HOST = "ledgerpilot.apps.grok.bot";

/** Stripe checkout and portal redirects. This is the only base those URLs may use. */
export const APP_BASE_URL = "https://ledgerpilot.apps.grok.bot";

export function stripeBillingUrls(headers?: Headers): { successUrl: string; cancelUrl: string; portalReturnUrl: string } {
  void headers;
  return {
    successUrl: `${APP_BASE_URL}/app/billing?status=success`,
    cancelUrl: `${APP_BASE_URL}/app/billing?status=cancel`,
    portalReturnUrl: `${APP_BASE_URL}/app/billing`,
  };
}

export function hostSeenByServer(forwardedHost: string | null, host: string | null): string {
  return (forwardedHost || host || "").split(",")[0].trim().split(":")[0].toLowerCase();
}

export function publicHostFor(seenHost: string): string | null {
  if (seenHost.endsWith(".vercel.app")) return PUBLIC_APP_HOST;
  return null;
}
