"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/utils/supabase/service";
import { isDeploymentOwner } from "@/app/lib/account/delete";
import { createShareLink, revokeShareLink } from "@/app/lib/pets/share";

// Settings -> Taiga share links. pet_share_tokens has RLS on with no policies
// (0069), so the session client cannot touch it; the store runs on the service
// client and every statement filters user_id. The getUser() check here is what
// supplies that id, so it comes first and the id never comes from the form.
//
// Minting a link is for the deployment owner only (MINDBOARD_OWNER_USER_ID /
// URC_OWNER_USER_ID): every link is a door from the open internet, and Taiga
// is the owner's cat. Revoking stays open to any user, for their own links.

export type ShareLinkState = { error: string | null; url?: string };

export async function createTaigaShareLink(
  _prev: ShareLinkState,
  formData: FormData,
): Promise<ShareLinkState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "not signed in" };
  if (!isDeploymentOwner(user.id, process.env)) {
    return { error: "share links aren't available for this account" };
  }

  const created = await createShareLink(createServiceClient(), user.id, formData.get("label"));
  if (!created.ok) return { error: created.error };

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const path = `/share/taiga/${created.value.token}`;
  revalidatePath("/settings");
  // The plaintext token exists only in this response; it is never stored.
  return { error: null, url: host ? `${proto}://${host}${path}` : path };
}

export async function revokeTaigaShareLink(
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "not signed in" };

  const revoked = await revokeShareLink(createServiceClient(), user.id, formData.get("id"));
  revalidatePath("/settings");
  return { error: revoked.ok ? null : revoked.error };
}
