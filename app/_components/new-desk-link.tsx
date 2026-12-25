import { DESK_PATH } from "@/app/lib/v2/desk-address";
import { LIVE_DESK_OPEN } from "@/app/lib/v2/live-switch";

/**
 * The old app's way to the new desk, in the row at the top of every screen a
 * signed-in user has (OnboardingController). Gone when the desk is closed.
 *
 * A plain anchor and not a Link on purpose: a Link would fetch the private desk
 * ahead of time from every old page and keep that copy in the browser.
 */
export function NewDeskLink() {
  if (!LIVE_DESK_OPEN) return null;
  return (
    <a
      href={DESK_PATH}
      className="flex h-11 items-center px-3 text-meta lowercase text-fg opacity-80 hover:opacity-100 transition-opacity"
    >
      new desk
    </a>
  );
}
