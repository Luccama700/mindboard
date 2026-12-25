// The Mind's own sheet: on a page without the Mind nothing else loads it.
import "../mind.css";

import type { CSSProperties } from "react";

import { placeStyle } from "@/app/lib/v2/view/look";
import type { BoardPlace } from "./look-places";

/**
 * A corner of the desk, inside the panel: two places with a card each and the
 * line of now, drawn by the same classes the desk draws them with, so it cannot
 * show a colour the desk would not. On a phone the panel covers most of the page
 * and this is what shows the choice as it is made.
 *
 * It is a picture. Everything in it is invented, and nothing in it is read out.
 */
export function LookPreview({ places }: { places: readonly BoardPlace[] }) {
  return (
    <div className="v2-look-preview" aria-hidden="true">
      <div className="v2-mind">
        {places.slice(0, 2).map((place, index) => (
          <div key={place.id} className="v2-mind-region" style={placeStyle(place.id) as CSSProperties}>
            <span className="v2-mind-region-name">{place.name}</span>
            <div className="v2-mind-card" data-light={index === 0 ? "3" : "1"}>
              <span className="v2-mind-card-title">{index === 0 ? "Lit today" : "Last week"}</span>
              <span className="v2-mind-card-line">{index === 0 ? "Next: a thing" : "Cooling"}</span>
            </div>
          </div>
        ))}
      </div>
      <span className="v2-look-now">10:20</span>
    </div>
  );
}
