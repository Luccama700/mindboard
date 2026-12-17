"use server";

import { redirect } from "next/navigation";

import { createServiceClient } from "@/utils/supabase/service";
import { looksLikeShareToken, shareLogCare, type ShareLogFailure } from "@/app/lib/pets/share";

// The share page's one write: a tap on a care button. The token in the form is
// the only credential; shareLogCare re-resolves it (unknown and revoked are
// refused), writes only pet_care_log for that link's owner + pet, and enforces
// the per-link rate limit. Nothing about the caller's session is used, so a
// signed-in visitor gets no more than an anonymous one.
export async function logTaigaCare(formData: FormData): Promise<void> {
  const token = formData.get("token");
  // Never build a redirect out of an arbitrary string.
  if (!looksLikeShareToken(token)) return;

  let code: ShareLogFailure | null = null;
  try {
    const result = await shareLogCare(createServiceClient(), token, formData.get("kind"));
    if (!result.ok) code = result.code;
  } catch {
    code = "failed";
  }
  redirect(`/share/taiga/${token}${code ? `?e=${code}` : "?ok=1"}`);
}
