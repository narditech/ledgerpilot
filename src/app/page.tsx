import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { BillingActions } from "@/components/billing-actions";
import { landingHeaderAccount, landingHeroAccount } from "@/domain/landing-nav";
import { clerkConfigured } from "@/server/auth";
import { stripeConfigured } from "@/server/billing";
import { sql } from "@/server/db";

export const dynamic = "force-dynamic";

export default function HomePage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  return <Home searchParams={searchParams} />;
}

async function Home({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const params = await searchParams;
  const clerk = clerkConfigured();
  let signedIn = false;
  let proViewer: { hasCustomer: boolean } | null = null;
  if (clerk) {
    const session = await auth();
    if (session.userId) {
      signedIn = true;
      const rows = await sql<{ plan: string; stripe_customer_id: string | null }>(
        "select plan, stripe_customer_id from users where id = $1",
        [session.userId],
      );
      if (rows[0]?.plan === "pro") proViewer = { hasCustomer: Boolean(rows[0].stripe_customer_id) };
    }
  }
  const headerAccount = landingHeaderAccount({ clerk, signedIn });
  const heroAccount = landingHeroAccount({ clerk, signedIn });
  return (
    <main>
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="font-display text-2xl">
          LedgerPilot
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          <Link href="/preview" className="btn-ghost">
            Try sample books
          </Link>
          {headerAccount === "dashboard" ? (
            <Link href="/app" className="btn-primary">
              Dashboard
            </Link>
          ) : headerAccount === "sign-in" ? (
            <Link href="/sign-in" className="btn-primary">
              Sign in
            </Link>
          ) : (
            <span className="text-ink/60">Sign-in waiting on Clerk</span>
          )}
        </nav>
      </header>
      <section className="mx-auto grid max-w-6xl gap-10 px-6 pb-16 pt-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
        <div>
          <p className="text-sm uppercase tracking-[0.18em] text-moss">Books, questions, approval</p>
          <h1 className="mt-3 font-display text-5xl leading-tight text-navy sm:text-6xl">A finance copilot that shows its work.</h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink/80">
            LedgerPilot is a small-business bookkeeping app. Import transactions, track invoices, and ask things like which invoices are overdue. The copilot reads your books through tools, then waits for your approval before it changes anything.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/preview" className="btn-primary">
              Ask the sample copilot
            </Link>
            {heroAccount === "dashboard" ? (
              <Link href="/app" className="btn-ghost">
                Dashboard
              </Link>
            ) : heroAccount === "sign-up" ? (
              <Link href="/sign-up" className="btn-ghost">
                Create an account
              </Link>
            ) : null}
          </div>
          {params.notice === "auth" ? (
            <p className="mt-4 text-sm text-clay">Sign-in is not live until the Clerk keys are added. The sample books still work.</p>
          ) : null}
        </div>
        <aside className="panel p-6">
          <p className="text-xs uppercase tracking-[0.16em] text-ink/50">What a reviewer can try</p>
          <ul className="mt-4 space-y-3 text-sm leading-relaxed">
            <li>Sign up with email, Google, or GitHub. Each account sees only its own books.</li>
            <li>New accounts start with fictional Northwind Studio sample data.</li>
            <li>Ask the copilot, then read the tool trace beside the answer.</li>
            <li>Approve a category or reconciliation proposal. Nothing is written before that.</li>
            <li>
              {proViewer
                ? "Your Pro subscription is managed in the Stripe customer portal."
                : "Upgrade on the Free or Pro page with Stripe test card 4242 4242 4242 4242."}
            </li>
          </ul>
        </aside>
      </section>
      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-16 md:grid-cols-3">
        {[
          ["Tools, not guesses", "The copilot calls list, search, overdue, summary, category, and reconciliation tools against your ledger."],
          ["A real MCP server", "The same finance tools are an MCP server you can attach to Claude Desktop or Cursor, and the app's agent uses that protocol too."],
          ["Guardrails and evals", "Writes need a person. Out-of-scope questions are refused. A scenario suite checks tool choice, arguments, JSON output, and those rules."],
        ].map(([title, body]) => (
          <article key={title} className="panel p-5">
            <h2 className="font-display text-2xl text-navy">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink/75">{body}</p>
          </article>
        ))}
      </section>
      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-16 md:grid-cols-2">
        <article className="panel p-6">
          <h2 className="font-display text-3xl text-navy">Free</h2>
          <p className="mt-2 text-sm text-ink/70">For trying the product on sample books.</p>
          <p className="mt-4 font-display text-4xl">$0</p>
          <ul className="mt-4 space-y-2 text-sm">
            <li>10 Claude copilot runs a day, then labelled demo mode</li>
            <li>Transactions, invoices, and CSV import</li>
            <li>Approval step before any write</li>
          </ul>
        </article>
        <article className="rounded-3xl bg-navy p-6 text-[#f4efe4] shadow-card">
          <h2 className="font-display text-3xl text-lime">Pro</h2>
          <p className="mt-2 text-sm text-paper/70">For a busier month of questions.</p>
          <p className="mt-4 font-display text-4xl text-lime">$19<span className="text-lg text-paper/70">/month</span></p>
          <ul className="mt-4 space-y-2 text-sm">
            <li>50 Claude copilot runs a day, then labelled demo mode</li>
            <li>Stripe Checkout in test mode, then the customer portal</li>
            <li>Same tools and the same approval step</li>
          </ul>
          <p className="mt-4 text-sm text-lime">Test card 4242 4242 4242 4242, any future expiry, any CVC, any ZIP.</p>
          {proViewer ? (
            <div className="mt-4">
              <BillingActions stripeReady={stripeConfigured()} hasCustomer={proViewer.hasCustomer} plan="pro" appearance="on-navy" />
            </div>
          ) : null}
        </article>
      </section>
      <footer className="mx-auto max-w-6xl px-6 pb-12 text-sm text-ink/60">
        <p>Built by Francisco Nardi Filho, senior software engineer and B2B contractor via Nardi Tech.</p>
        <p className="mt-1">MIT licensed. Without an Anthropic key the copilot stays in a clearly labelled demo mode, so the site still answers.</p>
      </footer>
    </main>
  );
}
