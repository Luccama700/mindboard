import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { createServiceClient } from "@/utils/supabase/service";
import { sharePageState } from "@/app/lib/pets/share";
import type { PetCareKind } from "@/app/lib/pets/care";
import { logTaigaCare } from "./actions";

// /share/taiga/<token>: Taiga's care log for someone without a Mindboard
// account (the roommate). INTERNET-FACING: no login, the token in the URL is
// the only access. It reads and writes pet_care_log for that link's owner and
// pet, and nothing else (app/lib/pets/share.ts). Unknown and revoked links get
// the same plain 404. No personal data is rendered: no owner name, no link
// label, only "you" or "someone" beside a time. Not indexed, no referrer, and
// next.config.ts adds X-Robots-Tag / no-store headers for /share/*.

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Taiga",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

const BUTTONS: { kind: PetCareKind; label: string }[] = [
  { kind: "fed_am", label: "fed (morning)" },
  { kind: "fed_pm", label: "fed (evening)" },
  { kind: "in", label: "she's in" },
  { kind: "litter", label: "litter done" },
  { kind: "water", label: "fresh water" },
  { kind: "play", label: "played" },
];

// Only known codes are rendered; the query string is never echoed.
const MESSAGES: Record<string, string> = {
  ok: "saved",
  rate: "too many taps, try again in a few minutes",
  failed: "could not save that, try again",
  gone: "this link doesn't work any more",
  kind: "unknown button",
};

// `at` is already an ISO string in the owner's zone, so the wall clock is
// characters 11-16; no conversion happens in the visitor's browser zone.
const clock = (iso: string) => iso.slice(11, 16);

function sinceLabel(days: number | null): string {
  if (days === null) return "not in the last 60 days";
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

export default async function TaigaSharePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ e?: string | string[]; ok?: string | string[] }>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const state = await sharePageState(createServiceClient(), token);
  if (!state) notFound();

  const errorCode = typeof query.e === "string" ? query.e : null;
  const message = errorCode ? MESSAGES[errorCode] : query.ok ? MESSAGES.ok : null;
  const { today } = state;
  const status = (kind: PetCareKind) => {
    const done = today.done.includes(kind);
    const last = today.last[kind];
    return done && last ? `${clock(last.at)} · ${last.by}` : "not yet";
  };

  return (
    <main className="min-h-screen px-5 pt-8 pb-16 max-w-md mx-auto space-y-6">
      <header className="space-y-1">
        <h1 className="text-display text-fg">taiga</h1>
        <p className="text-meta text-muted uppercase">today</p>
      </header>

      <dl className="glass-panel p-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body">
        <dt className="text-muted">morning food</dt>
        <dd className="text-fg text-right">{status("fed_am")}</dd>
        <dt className="text-muted">evening food</dt>
        <dd className="text-fg text-right">{status("fed_pm")}</dd>
        <dt className="text-muted">in</dt>
        <dd className="text-fg text-right">{status("in")}</dd>
        <dt className="text-muted">litter</dt>
        <dd className="text-fg text-right">{sinceLabel(today.days_since.litter)}</dd>
        <dt className="text-muted">water</dt>
        <dd className="text-fg text-right">{sinceLabel(today.days_since.water)}</dd>
      </dl>

      {message && (
        <p role="status" className={`text-meta ${errorCode ? "text-danger" : "text-muted"}`}>
          {message}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        {BUTTONS.map((b) => (
          <form key={b.kind} action={logTaigaCare}>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="kind" value={b.kind} />
            <button
              type="submit"
              className={`w-full min-h-14 px-3 rounded-2xl border text-action lowercase transition-colors ${
                today.done.includes(b.kind)
                  ? "border-accent text-fg bg-glass-panel"
                  : "border-line-strong text-fg bg-glass-panel hover:border-accent"
              }`}
            >
              {b.label}
            </button>
          </form>
        ))}
      </div>
    </main>
  );
}
