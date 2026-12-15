const IPV4 = /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

export function clientIp(headers: { get(name: string): string | null }): string {
  return (
    rightmostIp(headers.get("x-vercel-forwarded-for")) ??
    rightmostIp(headers.get("x-real-ip")) ??
    rightmostIp(headers.get("x-forwarded-for")) ??
    "unknown"
  );
}

export function rightmostIp(value: string | null): string | null {
  if (!value) return null;
  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const bare = parts[index].replace(/^\[|\]$/g, "");
    const ip = /^\d+\.\d+\.\d+\.\d+:\d+$/.test(bare) ? bare.replace(/:\d+$/, "") : bare;
    if (IPV4.test(ip) || (ip.includes(":") && IPV6.test(ip))) return ip;
  }
  return null;
}
