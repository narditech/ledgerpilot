import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { clerkConfigured } from "@/server/auth";

export const dynamic = "force-dynamic";

export default function SignInPage() {
  if (!clerkConfigured()) {
    return (
      <main className="mx-auto max-w-lg px-6 py-16">
        <h1 className="font-display text-4xl text-navy">Sign-in is not configured yet</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink/70">
          LedgerPilot uses Clerk for email, Google, and GitHub. Until those keys are set, use the sample books.
        </p>
        <Link href="/preview" className="btn-primary mt-6">
          Try sample books
        </Link>
      </main>
    );
  }
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <SignIn />
    </main>
  );
}
