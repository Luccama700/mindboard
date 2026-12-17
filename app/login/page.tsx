"use client";

import { createClient } from "@/utils/supabase/client";
import { CALENDAR_SCOPES } from "@/utils/google/scopes";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

/** What the login page says about a failed sign-in, from its ?error= value. */
function loginErrorMessage(code: string | null): string | null {
  if (code === null) return null;
  return "sign-in didn't go through. try again.";
}

export default function LoginPage() {
  // useSearchParams needs a Suspense boundary on a prerendered client page.
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const [loading, setLoading] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const callbackError = loginErrorMessage(useSearchParams().get("error"));
  const error = startError ?? callbackError;

  async function signInWithGoogle() {
    setLoading(true);
    setStartError(null);
    const supabase = createClient();
    // Preserve a relative ?next= (e.g. the MCP OAuth /authorize URL) across login.
    const rawNext = new URLSearchParams(window.location.search).get("next");
    const safeNext =
      rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : null;
    const callback = safeNext
      ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`
      : `${window.location.origin}/auth/callback`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callback,
        scopes: CALENDAR_SCOPES,
        queryParams: {
          access_type: "offline",
          prompt: "consent",
        },
      },
    });
    if (error) {
      setLoading(false);
      setStartError("couldn't reach google sign-in. try again.");
    }
  }

  return (
    <main className="min-h-dvh flex flex-col items-center justify-center px-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="max-w-sm w-full space-y-8">
        <div>
          <p className="text-muted text-xs tracking-widest uppercase mb-3">
            sign in
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-fg">
            mindboard
          </h1>
        </div>

        <button
          onClick={signInWithGoogle}
          disabled={loading}
          className="press w-full min-h-[52px] bg-accent text-accent-fg text-sm font-bold rounded-full px-6 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] hover:opacity-90 disabled:opacity-50"
        >
          {loading ? "redirecting..." : "continue with google →"}
        </button>

        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}

        <Link
          href="/"
          className="-ml-3 inline-flex min-h-11 items-center px-3 text-muted text-xs hover:text-fg transition-colors"
        >
          ← back
        </Link>
      </div>
    </main>
  );
}
