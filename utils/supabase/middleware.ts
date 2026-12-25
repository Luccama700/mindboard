import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { deskDoor } from "@/app/lib/v2/desk-door";
import { sessionAnswer } from "@/app/lib/v2/session-answer";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        // `headers` are the no-store cache headers @supabase/ssr asks for on
        // any response that sets auth cookies, so a CDN never caches one
        // user's refreshed session for the next visitor.
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
          Object.entries(headers ?? {}).forEach(([key, value]) =>
            supabaseResponse.headers.set(key, value),
          );
        },
      },
    },
  );

  const answer = sessionAnswer(await supabase.auth.getUser());

  // Every page passes through unchanged but the signed in desk, which sends a
  // signed out visitor to sign in.
  return deskDoor(request, supabaseResponse, answer);
}
