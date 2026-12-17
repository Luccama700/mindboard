import { revokeTaigaShareLink } from "@/app/actions/pet-share";
import { buttonClass } from "@/app/_components/ui";
import { createServiceClient } from "@/utils/supabase/service";
import { listShareLinks } from "@/app/lib/pets/share";
import { RevokeForm } from "./revoke-form";
import { TaigaShareForm } from "./taiga-share-form";

// Settings -> taiga share links: the roommate's way into Taiga's care log
// (/share/taiga/<token>), with no Mindboard account. Server component; the
// store runs on the service client (pet_share_tokens is service-role only)
// with the signed-in user's id, which the settings page resolved.

export async function TaigaShareLinks({ userId }: { userId: string }) {
  const links = await listShareLinks(createServiceClient(), userId);
  const live = links.filter((l) => l.revoked_at === null);

  return (
    <div className="space-y-2">
      <p className="text-meta text-muted leading-relaxed">
        a link lets someone see and log taiga&apos;s feeding, litter, water and
        play without signing in. it reaches that log and nothing else.
        revoking stops it at once.
      </p>

      {live.map((link) => (
        <div key={link.id} className="glass-panel p-3 flex items-center gap-2">
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-accent" />
          <span className="flex-1 min-w-0 text-body text-fg break-words">{link.label}</span>
          <span className="text-meta text-muted shrink-0">
            {link.last_used_at ? `used ${link.last_used_at.slice(0, 10)}` : "not used yet"}
          </span>
          <RevokeForm
            action={revokeTaigaShareLink}
            id={link.id}
            label="revoke"
            className={buttonClass("danger")}
          />
        </div>
      ))}

      <TaigaShareForm />
    </div>
  );
}
