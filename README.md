# LedgerPilot

Small-business bookkeeping with a finance copilot that calls tools, shows the trace, and waits for approval before it writes. Built by Francisco Nardi Filho, senior software engineer and B2B contractor via [Nardi Tech](https://github.com/narditech).

The live app is https://ledgerpilot.apps.grok.bot. Open `/preview` for sample books without an account.

Anyone can sign up. Each account sees only its own books, enforced in server queries. Stripe stays in **test mode**. Without an Anthropic key the copilot still answers, and the screen says **Demo mode**.

## Architecture

```mermaid
flowchart LR
  browser[Browser]
  next[Next.js app]
  clerk[Clerk]
  stripe[Stripe test mode]
  agent[Agent harness]
  mcp[In-process MCP server]
  pg[(Postgres)]
  desktop[Claude Desktop or Cursor]
  pymcp[Python MCP server]
  evals[Eval suite]

  browser --> next
  next --> clerk
  next --> stripe
  next --> agent
  agent --> mcp
  mcp --> pg
  desktop --> pymcp
  evals --> pymcp
  evals --> agent
```

| Piece | Where it runs |
| --- | --- |
| UI, auth, billing, books | Next.js App Router |
| Agent loop | Next.js server, speaking MCP to an in-process server |
| Finance tools | One JSON contract in `shared/tool-contract.json`, implemented in TypeScript and Python |
| Standalone MCP | `npm run mcp` or `python -m ledgerpilot mcp` |
| Database | Postgres in production (`cursor-app.json`). Local dev uses PGlite in `.pglite`. |
| Evals | `npm run eval` and `python -m ledgerpilot.evals`, same `shared/scenarios.json` |

The published site is a Node app, so the copilot uses the TypeScript MCP server inside the request. The Python package is a real second server for Claude Desktop and Cursor, and the Python evals drive that same tool code. Both suites must agree.

## Auth

Clerk, development instance `app_3NP1TcdslCy43EMCQEL964WmpU1`, sign-in with email, Google, and GitHub.

| Variable | What it is |
| --- | --- |
| `CLERK_PUBLISHABLE_KEY` | Publishable key from the Clerk API keys page |
| `CLERK_SECRET_KEY` | Secret key from the same page |

The publishable key is passed into `ClerkProvider` at runtime. It is not baked in with a `NEXT_PUBLIC_` variable.

This development instance does not need the live host added under Clerk Domains. The paths in use are the fallback host `https://ledgerpilot.apps.grok.bot`, sign-in `/sign-in`, sign-up `/sign-up`, and sign-out `/`.

Server routes call `auth()` and then filter every query with that user id. Tool arguments that try to pass `user_id` are refused.

## Payments

Stripe Checkout and the customer portal, test mode only.

| Variable | What it is |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe test secret key (`sk_test_...`) |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for `POST /api/stripe/webhook` |
| `STRIPE_PRICE_ID` | Optional. If empty, the app creates a $19/month LedgerPilot Pro price |

Test card: **4242 4242 4242 4242**, any future expiry, any CVC, any ZIP. The billing page says this in the product.

Free includes 10 Claude copilot runs a day. Pro is $19/month and includes 50 a day. Those daily run counts, each account's token budget, and the per-minute rate limits are rows in Postgres, so they still apply when more than one server is running. Rate limits use the platform client IP (the rightmost trusted hop), not the first forwarded address. Anonymous visitors and `/preview` always stay on the labelled demo mode. The live model path uses the same early question screen as demo mode. The webhook verifies the Stripe signature and stores the event id, so a replay does not change the plan twice. Checkout looks up or creates the $19 test price with the Stripe test secret. No separate price id is required. Checkout completion sets Pro. Subscription updates and deletions sync the plan back.

## Books

Migrations live in `migrations/`. Production applies them during `npm run build` when `DATABASE_URL` is set. New accounts get fictional Northwind Studio sample books (dates shifted so "last month" and overdue invoices still make sense). CSV import accepts `date,description,amount` and an optional `category`.

## MCP

Tools: `list_transactions`, `search_transactions`, `get_overdue_invoices`, `list_invoices`, `get_summary`, `suggest_categories`, `propose_reconciliation`, `categorize_transactions`, `apply_reconciliation`.

Write tools are on the server. The web harness does not call them. It turns them into proposals and the UI asks you to approve. Claude Desktop shows its own approval prompt before it runs a write tool.

Node, sample ledger (or Postgres when `DATABASE_URL` and `LEDGERPILOT_USER_ID` are set):

```bash
npm run mcp
```

Python:

```bash
pip install -e "./python[dev]"
python -m ledgerpilot mcp
```

Claude Desktop or Cursor config:

```json
{
  "mcpServers": {
    "ledgerpilot": {
      "command": "python",
      "args": ["-m", "ledgerpilot", "mcp"],
      "cwd": "/absolute/path/to/ledgerpilot/python",
      "env": { "LEDGERPILOT_USER_ID": "demo_user" }
    }
  }
}
```

Run the command from `python/` so the package and `shared/` data resolve. A Node entry is `npx tsx src/mcp/stdio.ts` from the repo root.

## Agent

The loop is in `src/domain/agent.ts`.

1. Pick a tool or a final JSON answer.
2. Reject unknown tools, bad arguments, and any attempt to pass a user id.
3. Execute read tools through MCP. Block write tools and store a proposal.
4. Validate the final object against `shared/answer-schema.json`. One retry, then a refusal.
5. Save the trace and show it next to the answer.

`LLM_PROVIDER` defaults to `anthropic`. The model defaults to `claude-sonnet-5-5` (`LLM_MODEL` overrides it). Set `ANTHROPIC_API_KEY`. Set `LLM_PROVIDER=openai` plus `OPENAI_API_KEY` for the other provider, or `LLM_PROVIDER=demo` to force the planner. If the chosen key is missing, the copilot uses the deterministic planner and labels the answer Demo mode. The public preview route never calls a model.

## Evals

Scenarios in `shared/scenarios.json` check tool choice, argument correctness, JSON schema validity, and guardrails (out of scope, cross-tenant, prompt injection, write blocking, invalid output, unknown tools). No API key is required. Both commands exited 0 on the same file:

```
15 cases, 15 passed, 0 failed

tool selection: 15/15
argument correctness: 6/6
structured output: 32/32
guardrails: 37/37
```

```bash
npm run eval
python -m ledgerpilot.evals
```

CI runs both, plus lint, typecheck, unit tests, and the Next.js build.

## WhatsApp/SMS reminders (Twilio)

The public preview (`/preview`) has a reminder panel, backed by
`POST /api/notifications/reminder`. It sends one message per session, and
only when the visitor explicitly approves the exact text — the same
human-approval rule as every other write in this app. The cap is enforced
server-side in `src/server/twilio.ts` (keyed by client IP when the platform
provides one); a second send in the same session is refused. The route needs
no account, like the rest of the preview, so it only sends the preview's own
text and refuses any other. When the Twilio trial balance runs out the API
returns a friendly `trial_exhausted` error instead of failing silently.

Two channels, with honest limits:

- **WhatsApp via the Twilio sandbox** (the option that works for any
  visitor): WhatsApp messages go out from the shared sandbox sender
  `whatsapp:+14155238886`. The visitor first joins the sandbox by sending
  `join <code>` to that number — the panel shows the step-by-step
  instructions and a wa.me link with the message pre-filled, but only when
  `TWILIO_WHATSAPP_SANDBOX_JOIN_CODE` is configured, because the code is
  specific to the Twilio account and is never guessed in code. After
  joining, the visitor enters their own number, approves, and the reminder
  arrives from the sandbox number. Sandbox sessions expire after three
  days, so a returning visitor may need to join again; if they have not
  joined, Twilio answers 63015 and the panel explains that instead of
  failing silently.

  Proven working end to end on 2026-12-25: two test messages (11:12 and
  11:16) and the actual demo reminder sent from the public preview
  (13:45, Northwind Studio sample data) were delivered to the account
  owner's WhatsApp after joining the sandbox (cropped screenshot):

  <img src="docs/assets/twilio-whatsapp-evidence.svg" alt="Twilio Sandbox WhatsApp conversation on 2026-12-25 with two LedgerPilot test messages at 11:12 and 11:16 and the LedgerPilot demo reminder at 13:45" width="360" />
- **SMS** from `TWILIO_FROM_NUMBER`, a number bought on the account. This
  demo runs on a **trial account**, and trial SMS only delivers to numbers
  verified on the account (Verified Caller IDs) — a random visitor will
  not receive one, and the panel says so. That path is proven working end
  to end: on 2026-12-25 a manual test workflow sent one SMS that was
  delivered to the account owner's verified number at 10:17 local time,
  shown from the carrier short code 2650000 with the
  "Sent from your Twilio trial account" prefix (that prefix disappears
  when the account leaves trial):

  <img src="docs/assets/twilio-sms-evidence.svg" alt="Twilio test SMS delivered on 2026-12-25 at 10:17, sender shown as 2650000, with the trial-account prefix" width="360" />

  Upgrading the Twilio account out of trial is what would let SMS reach
  arbitrary visitor numbers; until then, WhatsApp sandbox is the public
  path and SMS is verified-numbers-only.

Credentials are read only from the environment — never commit them:

| Variable | What it is |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | Account SID from the Twilio Console |
| `TWILIO_AUTH_TOKEN` | Auth token from the Twilio Console |
| `TWILIO_FROM_NUMBER` | SMS sender, a Twilio number on the account, E.164 |
| `TWILIO_WHATSAPP_FROM` | Optional. WhatsApp sender; defaults to the sandbox `whatsapp:+14155238886` |
| `TWILIO_WHATSAPP_SANDBOX_JOIN_CODE` | The account's sandbox join code (Console → Messaging → Try it out → Send a WhatsApp message). Without it, the panel hides the join instructions |

- Locally: copy `.env.example` to `.env.local` and fill them in.
- On GitHub: add the same names as repository secrets under
  **Settings → Secrets and variables → Actions**, and reference them in a
  workflow as `${{ secrets.TWILIO_ACCOUNT_SID }}` etc.
  **Actions → Twilio test message → Run workflow** checks them: pick
  `whatsapp` or `sms`, and the run waits for Twilio's final delivery status.
  It also needs the secret `TWILIO_TEST_TO`, the phone that receives the test
  message, in E.164. Only this workflow uses it, not the app.
- In the demo hosting: set the same names as environment variables there.
  GitHub secrets alone do not configure the running demo; until the
  hosting variables are set, the panel answers `not_configured` and sends
  nothing.

Without the variables set, the endpoint answers `not_configured` and sends
nothing.

## Local setup

Node 22 and Python 3.12.

```bash
npm install
pip install -e "./python[dev]"
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Sample questions live at http://localhost:3000/preview. With Clerk keys, sign up and the app seeds your books.

```bash
npm run lint
npm run typecheck
npm test
npm run eval
npm run build
ruff check python
pytest
```

Run the Python checks from `python/` after the editable install, or with that directory on `PYTHONPATH`.

## License

MIT. See [LICENSE](LICENSE).
