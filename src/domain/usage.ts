import { PLAN_LIMITS, type Plan } from "./types";

export const MAX_OUTPUT_TOKENS = 1024;
export const ACCOUNT_DAILY_TOKEN_BUDGET = 50_000;
export const GLOBAL_DAILY_TOKEN_BUDGET = 100_000;
export const ASSISTANT_BREAK_MESSAGE = "The AI assistant is taking a break for today. Try again tomorrow.";
export const USER_RATE_LIMIT = 8;
export const IP_RATE_LIMIT = 20;
export const WRITE_RATE_LIMIT = 30;
export const RATE_WINDOW_MS = 60_000;

export function runsUsedToday(used: number, periodStart: string, today: string): number {
  return periodStart.slice(0, 10) === today.slice(0, 10) ? used : 0;
}

export function planLimit(plan: Plan): number {
  return PLAN_LIMITS[plan];
}

export function applyTokenBudget(
  usedTokens: number,
  day: string,
  today: string,
  reserve: number,
  budget = ACCOUNT_DAILY_TOKEN_BUDGET,
): { allowed: boolean; used: number } {
  const current = day === today ? usedTokens : 0;
  if (reserve < 1 || current + reserve > budget) return { allowed: false, used: current };
  return { allowed: true, used: current + reserve };
}

export type CopilotChoice = "provider" | "demo";

export function selectCopilotMode(input: {
  signedIn: boolean;
  providerConfigured: boolean;
  withinUserCap: boolean;
  withinBudget: boolean;
}): CopilotChoice {
  if (!input.signedIn || !input.providerConfigured || !input.withinUserCap || !input.withinBudget) return "demo";
  return "provider";
}
