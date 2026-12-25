"use client";

import type { PaneId } from "@/app/lib/v2/tiles";
import { OLD_FEATURES, OLD_PAGES_COPY, PANE_LINKS } from "@/app/lib/v2/view/old-pages";
import "./old-page-links.css";

/**
 * The one line under a pane: the old page that changes what the pane shows.
 * The desk reads and the old pages save, so the way to edit is always in view
 * and never a control that would not work. Plain links, so a tap loads the old
 * page whole, with its own capture bar.
 */
export function PaneLinks({ pane, title }: { pane: PaneId; title: string }) {
  const links = Object.hasOwn(PANE_LINKS, pane) ? PANE_LINKS[pane] : [];
  if (links.length === 0) return null;
  return (
    <p className="v2-pane-links" role="group" aria-label={`${title}: ${OLD_PAGES_COPY.foot}`}>
      <span aria-hidden="true">{OLD_PAGES_COPY.foot}</span>
      {links.map((link) => (
        <a key={link.href} href={link.href}>
          {link.title}
        </a>
      ))}
    </p>
  );
}

/** "Where did it go?": every feature of the old app by its old name, folded until asked for. */
export function WhereDidItGo() {
  return (
    <details className="v2-where">
      <summary>{OLD_PAGES_COPY.whereHead}</summary>
      <p>{OLD_PAGES_COPY.whereLine}</p>
      <dl>
        {OLD_FEATURES.map((feature) => (
          <div key={feature.id}>
            <dt>{feature.was}</dt>
            <dd>
              {feature.now}{" "}
              <a href={feature.link.href}>{feature.link.title}</a>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
