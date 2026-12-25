"use client";

import { useRef, useState } from "react";
import type { WhatsappSandboxInfo } from "@/server/twilio";

type Channel = "whatsapp" | "sms";

// Demo reminder panel. Nothing is sent until the visitor picks a channel,
// enters their own number and explicitly approves the exact message; the
// server additionally caps each session at one message.
//
// WhatsApp goes through the Twilio sandbox: the visitor first joins it by
// sending the account's join code to the shared sandbox number, and only
// then can the demo message them. The join instructions are rendered only
// when the server was configured with TWILIO_WHATSAPP_SANDBOX_JOIN_CODE
// (see whatsappSandboxInfo in src/server/twilio.ts); no code is invented
// in the browser. SMS on the trial account only reaches numbers verified
// on the Twilio account, which the panel says out loud.
export function ReminderPanel({
  sandbox,
  defaultBody,
}: {
  sandbox: WhatsappSandboxInfo | null;
  defaultBody: string;
}) {
  const [channel, setChannel] = useState<Channel>("whatsapp");
  const [to, setTo] = useState("");
  const [approved, setApproved] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const sessionId = useRef<string | null>(null);

  async function send() {
    // Random per visitor: the server falls back to it when it sees no client IP.
    sessionId.current ??= crypto.randomUUID();
    setPending(true);
    setStatus(null);
    try {
      const response = await fetch("/api/notifications/reminder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: sessionId.current, approved, to: to.trim(), body: defaultBody, channel }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        channel?: Channel;
        error?: string;
      };
      if (data.ok) {
        setStatus({
          ok: true,
          text: `Sent. One ${data.channel === "sms" ? "SMS" : "WhatsApp message"} is on its way to ${to.trim()}. This session has used its one demo message.`,
        });
      } else {
        setStatus({ ok: false, text: data.error ?? "The reminder could not be sent." });
      }
    } catch {
      setStatus({ ok: false, text: "The reminder could not be sent. Check your connection and try again." });
    } finally {
      setPending(false);
    }
  }

  const canSend = approved && to.trim().length >= 8 && !pending;

  return (
    <div className="panel p-5">
      <h2 className="font-display text-2xl text-navy">Get this reminder on your phone</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink/70">
        One demo message per session, and only after you approve the exact text below. Nothing is sent
        automatically.
      </p>

      <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Reminder channel">
        <button
          type="button"
          role="radio"
          aria-checked={channel === "whatsapp"}
          className={channel === "whatsapp" ? "btn-primary" : "btn-ghost"}
          onClick={() => setChannel("whatsapp")}
        >
          WhatsApp (sandbox)
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={channel === "sms"}
          className={channel === "sms" ? "btn-primary" : "btn-ghost"}
          onClick={() => setChannel("sms")}
        >
          SMS
        </button>
      </div>

      {channel === "whatsapp" ? (
        sandbox ? (
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink/80">
            <li>
              Join the Twilio WhatsApp sandbox: send{" "}
              <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-[13px]">{sandbox.joinMessage}</code>{" "}
              to <span className="font-medium">{sandbox.sandboxNumber}</span> on WhatsApp.{" "}
              <a className="font-medium text-moss underline" href={sandbox.waMeUrl} target="_blank" rel="noreferrer">
                Open WhatsApp with the message ready
              </a>
              . Twilio replies to confirm you joined; the sandbox session lasts three days.
            </li>
            <li>Enter the same WhatsApp number below, in international format (for example +55 11 99999-9999).</li>
            <li>Approve the message and send. It arrives from the sandbox number.</li>
          </ol>
        ) : (
          <p className="mt-4 text-sm leading-relaxed text-ink/70">
            WhatsApp delivery uses the Twilio sandbox, which needs a join code configured on the server
            (TWILIO_WHATSAPP_SANDBOX_JOIN_CODE). That is not set on this deployment yet, so the join
            instructions are hidden rather than guessed.
          </p>
        )
      ) : (
        <p className="mt-4 text-sm leading-relaxed text-ink/70">
          Honest limit: this demo runs on a Twilio trial account, and trial SMS only reaches numbers
          verified on the account (Verified Caller IDs). If your number is not one of them, Twilio will
          refuse and the panel will say so. The WhatsApp sandbox option works for any visitor who joins it.
        </p>
      )}

      <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <label className="block text-sm">
          <span className="mb-1 block text-ink/70">Your number, international format</span>
          <input
            className="field"
            type="tel"
            autoComplete="tel"
            placeholder="+55 11 99999-9999"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
        <button type="button" className="btn-primary" disabled={!canSend} onClick={() => void send()}>
          {pending ? "Sending..." : `Send one ${channel === "sms" ? "SMS" : "WhatsApp message"}`}
        </button>
      </div>

      <label className="mt-4 flex items-start gap-2 text-sm leading-relaxed text-ink/80">
        <input
          type="checkbox"
          className="mt-1"
          checked={approved}
          onChange={(event) => setApproved(event.target.checked)}
        />
        <span>
          I approve sending exactly this message to my number:{" "}
          <span className="font-medium text-ink">“{defaultBody}”</span>
        </span>
      </label>

      {status ? (
        <p className={`mt-3 text-sm ${status.ok ? "text-moss" : "text-clay"}`} role="status">
          {status.text}
        </p>
      ) : null}
    </div>
  );
}
