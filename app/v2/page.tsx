// /v2: the way in. It sends the visitor to the desk and shows nothing itself.
//
// It is gated exactly as every page under app/v2 is, and for the same reasons,
// which are written out at the top of app/v2/today/page.tsx: the gate decides
// synchronously, so a route that is switched off answers a real 404 before
// anything streams, and the redirect, which has to wait for the loopback check
// and for the search parameters, lives in the async child. It reads no data.
//
// Three search parameters are carried over to the desk (app/lib/v2/desk-address).
// For the signed in desk this page asks nobody who they are: it holds nothing,
// and the desk it sends them to does the asking.

import { notFound, redirect } from "next/navigation";

import { deskAddress, type Search } from "@/app/lib/v2/desk-address";
import { requireLoopback, screenSource, type DeskSource } from "@/app/lib/v2/source";

// The gate reads environment variables, so this runs per request rather than
// once at build time.
export const dynamic = "force-dynamic";

export default function V2RootPage(props?: { searchParams?: Promise<Search> }) {
  const source = screenSource({
    V2_FIXTURES: process.env.V2_FIXTURES,
    V2_LOCAL_SNAPSHOT: process.env.V2_LOCAL_SNAPSHOT,
    VERCEL_ENV: process.env.VERCEL_ENV,
  }, "or-live");
  if (source === null) notFound();

  return <Onward source={source} searchParams={props?.searchParams} />;
}

/** The redirect, after the loopback check like every other child. */
async function Onward({
  source,
  searchParams,
}: {
  source: DeskSource;
  searchParams?: Promise<Search>;
}): Promise<never> {
  await requireLoopback(source);
  const asked = searchParams === undefined ? {} : await searchParams;
  redirect(deskAddress(asked));
}
