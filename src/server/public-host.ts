export const PUBLIC_APP_HOST = "ledgerpilot.apps.grok.bot";

export function hostSeenByServer(forwardedHost: string | null, host: string | null): string {
  return (forwardedHost || host || "").split(",")[0].trim().split(":")[0].toLowerCase();
}

export function publicHostFor(seenHost: string): string | null {
  if (seenHost.endsWith(".vercel.app")) return PUBLIC_APP_HOST;
  return null;
}
