import { auth, clerkClient } from "@clerk/nextjs/server";
import { HttpError } from "./http";
import { ensureUser } from "./repo";

const profiles = new Map<string, { email: string | null; name: string | null; at: number }>();

export function clerkConfigured(): boolean {
  return Boolean(process.env.CLERK_SECRET_KEY?.trim() && process.env.CLERK_PUBLISHABLE_KEY?.trim());
}

export async function requireUser(): Promise<{ id: string; email: string | null; name: string | null }> {
  if (!clerkConfigured()) throw new HttpError("Sign-in is waiting on Clerk keys.", 503);
  const session = await auth();
  if (!session.userId) throw new HttpError("Sign in required.", 401);
  const cached = profiles.get(session.userId);
  const fresh = cached && Date.now() - cached.at < 5 * 60 * 1000 ? cached : await loadProfile(session.userId);
  profiles.set(session.userId, fresh);
  await ensureUser(session.userId, fresh.email, fresh.name);
  return { id: session.userId, email: fresh.email, name: fresh.name };
}

async function loadProfile(userId: string): Promise<{ email: string | null; name: string | null; at: number }> {
  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const email =
    user.emailAddresses.find((item) => item.id === user.primaryEmailAddressId)?.emailAddress ??
    user.emailAddresses[0]?.emailAddress ??
    null;
  return { email, name: user.fullName || user.username || null, at: Date.now() };
}
