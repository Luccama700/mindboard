"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import type { PaneId, TileSet } from "@/app/lib/v2/tiles";

import { deskHref } from "../use-tiles";
import {
  OLD_APP,
  PHONE_OLD_PAGES,
  phoneCurrent,
  phoneDestinations,
  phoneOtherLayouts,
  phonePress,
  type PhoneItem,
  type PhoneSpot,
} from "./destinations";
import { bringToday, phonePage, useKeyboardFit, useOnline } from "./fit";
import { DeskAbout } from "./about";
import { useTopAway } from "./top-away";
import "./phone.css";

export const PHONE_COPY = {
  nav: "Mindboard",
  more: "More",
  views: "On this desk",
  old: "Old pages",
  oldOffline: "These need a connection. They open once you are back online.",
  arrange: "Arrange the panes of this view",
  again: "Read everything again",
} as const;

const SHEET_ID = "v2-phone-more";

/** One mark an item, drawn in the text's own colour. Decoration: the word beside it is the name. */
const ICONS: Record<PhoneItem | "more", ReactNode> = {
  mind: (
    <>
      <rect x="3" y="4" width="8" height="7" rx="2" />
      <rect x="13" y="8" width="8" height="7" rx="2" />
      <rect x="5" y="14" width="6" height="6" rx="2" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M8 3v4M16 3v4" />
    </>
  ),
  quests: <path d="M6 21V4h12l-3 4 3 4H6" />,
  money: (
    <>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </>
  ),
  more: <path d="M4 7h16M4 12h16M4 17h16" />,
};

function Icon({ item }: { item: PhoneItem | "more" }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      {ICONS[item]}
    </svg>
  );
}

/** An unmodified primary press: kept in the browser. Anything else is the anchor's own. */
function plain(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * The phone's bottom bar: Mind, Calendar, Quests, Money and More, under 1024px
 * only (phone.css). The bar above it (desk-bar.tsx) keeps the panes of the view
 * that is open; this one goes between views.
 *
 * ANCHORS FIRST. Each item is a link to the view's own address, so it works
 * before the page's script has arrived on a slow line; once it has, a press
 * opens the view here, with nothing asked of the server, so it works without a
 * connection too.
 *
 * MORE holds the views with no item of their own, the old pages, the way to
 * arrange the panes, and a way to read everything again, because an installed
 * app has no reload button.
 */
export function PhoneNav({
  set,
  front,
  date,
  week = null,
  onSpot,
}: {
  set: TileSet;
  /** The pane in front on the phone. */
  front: PaneId | null;
  date: string | null;
  week?: string | null;
  onSpot(spot: PhoneSpot): void;
}) {
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const online = useOnline();
  useKeyboardFit();
  useTopAway(`${set.current} ${front ?? ""}`);

  const destinations = phoneDestinations(set);
  const current = phoneCurrent(destinations, set.current, front);
  const others = phoneOtherLayouts(set, destinations);

  useEffect(() => {
    if (front === "calendar") bringToday();
  }, [front]);

  useEffect(() => {
    if (!open) return undefined;
    const onPress = (event: Event) => {
      if (event.target instanceof Node && nav.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    setOpen(false);
    more.current?.focus();
  };

  const spotLink = (spot: PhoneSpot, shown: boolean, children: ReactNode, item?: PhoneItem) => (
    <a
      href={deskHref(spot.layout, date, week)}
      data-item={item}
      data-in-page=""
      aria-current={shown ? "page" : undefined}
      onClick={(event) => {
        if (!plain(event)) return;
        event.preventDefault();
        // The sheet's link is about to be hidden with it: the focus goes back to More.
        if (item === undefined) more.current?.focus();
        setOpen(false);
        onSpot(spot);
        // Pressed again while it is open: back to today, as from any other view.
        if (item === "calendar") bringToday();
      }}
    >
      {children}
    </a>
  );

  /** Another load, so it is held without a connection (useHoldLinks), and says so. */
  const oldLink = (page: { title: string; href: string }) => (
    <a href={page.href} aria-disabled={online ? undefined : true}>
      {page.title}
    </a>
  );

  return (
    <nav ref={nav} className="v2-phone-nav" aria-label={PHONE_COPY.nav} onKeyDown={onKeyDown}>
      <ul className="v2-phone-items">
        {destinations.map((to) => (
          <li key={to.item}>
            {spotLink(
              phonePress(set, to),
              to.item === current,
              <>
                <Icon item={to.item} />
                <span>{to.label}</span>
              </>,
              to.item,
            )}
          </li>
        ))}
        <li>
          <button
            ref={more}
            type="button"
            data-item="more"
            aria-expanded={open}
            aria-controls={SHEET_ID}
            aria-current={current === null ? "true" : undefined}
            onClick={() => setOpen((was) => !was)}
          >
            <Icon item="more" />
            <span>{PHONE_COPY.more}</span>
          </button>
        </li>
      </ul>

      <div id={SHEET_ID} className="v2-phone-sheet" hidden={!open}>
        {others.length > 0 && (
          <>
            <h2>{PHONE_COPY.views}</h2>
            <ul>
              {others.map((meta) => (
                <li key={meta.id}>
                  {spotLink({ layout: meta.id, pane: null }, meta.id === set.current && current === null, meta.title)}
                </li>
              ))}
            </ul>
          </>
        )}
        <h2>{PHONE_COPY.old}</h2>
        {!online && <p>{PHONE_COPY.oldOffline}</p>}
        <ul>
          <li>{oldLink(OLD_APP)}</li>
          {PHONE_OLD_PAGES.map((page) => (
            <li key={page.href}>{oldLink(page)}</li>
          ))}
        </ul>
        <div className="v2-phone-acts">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              // The panes' own list, in the bar above, which shows itself while it is open.
              const list = document.querySelector<HTMLElement>(".v2-desk-bar .v2-desk-arrange-toggle");
              list?.click();
              list?.focus();
            }}
          >
            {PHONE_COPY.arrange}
          </button>
          <button type="button" disabled={!online} onClick={() => phonePage.reload()}>
            {PHONE_COPY.again}
          </button>
        </div>
        <DeskAbout />
      </div>
    </nav>
  );
}

