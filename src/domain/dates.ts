const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isoDate(year: number, month: number, day: number): string {
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.toISOString().slice(0, 10);
}

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function shiftMonth(asOf: string, delta: number): { year: number; month: number } {
  const [year, month] = asOf.split("-").map(Number);
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function monthRange(asOf: string, which: "this" | "last"): { date_from: string; date_to: string } {
  if (which === "this") {
    const [year, month] = asOf.split("-").map(Number);
    return { date_from: isoDate(year, month, 1), date_to: asOf };
  }
  const { year, month } = shiftMonth(asOf, -1);
  return { date_from: isoDate(year, month, 1), date_to: isoDate(year, month, lastDayOfMonth(year, month)) };
}

export function monthName(iso: string): string {
  const month = Number(iso.slice(5, 7));
  return MONTHS[month - 1] ?? iso;
}

export function formatDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${SHORT_MONTHS[month - 1]} ${year}`;
}

export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function todayIso(): string {
  const frozen = process.env.LEDGERPILOT_TODAY?.trim();
  if (frozen && isIsoDate(frozen)) return frozen;
  return new Date().toISOString().slice(0, 10);
}

export function shiftIso(iso: string, dayDelta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dayDelta)).toISOString().slice(0, 10);
}

export function sampleDayDelta(asOf: string): number {
  const base = Date.parse("2026-12-13T00:00:00Z");
  const now = Date.parse(`${asOf}T00:00:00Z`);
  return Math.round((now - base) / 86_400_000);
}
