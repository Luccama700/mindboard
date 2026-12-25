import { OLD_APP_PATH } from "@/app/lib/v2/desk-address";
import "./old-app-link.css";

/**
 * The way back to the old app: on the phone's top bar, and on the rail right
 * under the layouts, because the rail's own list of old pages is below the fold
 * of a laptop. A plain anchor on purpose: the old app is read
 * fresh, and the desk leaves nothing of itself behind on it.
 */
export function OldAppLink() {
  return (
    <a className="v2-desk-old-app" href={OLD_APP_PATH}>
      Old app
    </a>
  );
}
