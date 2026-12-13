import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { clerkConfigured } from "@/server/auth";

export const dynamic = "force-dynamic";

export default function SignUpPage() {
  if (!clerkConfigured()) {
    return (
      <main className="mx-auto max-w-lg px-6 py-16">
        <h1 className="font-display text-4xl text-navy">Accounts open when Clerk is connected</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink/70">You can still ask questions against the fictional Northwind Studio books.</p>
        <Link href="/preview" className="btn-primary mt-6">
          Try sample books
        </Link>
      </main>
    );
  }
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <SignUp />
    </main>
  );
}
