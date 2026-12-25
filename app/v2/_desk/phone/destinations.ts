// The phone's destinations: which layout (and pane) each item of the bottom
// bar opens, and which one is marked. Pure, so the same desk gives the same bar
// on the server and in the browser.
//
// THREE ARE LAYOUTS AND ONE IS A PANE. Mind, Quests and Money are the built in
// layouts of those names. Calendar is the calendar's own pane, which the phone
// keeps in front of Week and last on Today, so it opens the first layout that
// has it. A layout the person hid is never opened (the engine refuses it), so
// an item with nowhere to go is left out instead of doing nothing.

import {
  arrangementOf,
  openPanes,
  type BuiltInLayoutId,
  type LayoutId,
  type PaneId,
  type TileSet,
} from "@/app/lib/v2/tiles";

import { ELSEWHERE } from "../tutorial/copy";

export type PhoneItem = "mind" | "calendar" | "quests" | "money";

/** Where a press goes: a layout the desk shows, and the pane to put in front of it. */
export interface PhoneSpot {
  layout: LayoutId;
  /** Null leaves the layout's own front pane. */
  pane: PaneId | null;
}

export interface PhoneDestination extends PhoneSpot {
  item: PhoneItem;
  label: string;
}

/** The layouts the desk shows, in the person's order. */
function visibleLayouts(set: TileSet) {
  return set.layouts.filter((meta) => !set.hidden.includes(meta.id));
}

/**
 * Where a pane can be shown on the phone: the layout on screen when it has it,
 * then the layouts named in `first`, then any other. Null when none shows it.
 */
export function phoneSpot(set: TileSet, pane: PaneId, first: readonly LayoutId[] = []): PhoneSpot | null {
  const visible = visibleLayouts(set).map((meta) => meta.id);
  const order = [set.current, ...first, ...visible].filter((id) => visible.includes(id));
  const layout = order.find((id) => openPanes(arrangementOf(set, id, "compact").tree).includes(pane));
  return layout === undefined ? null : { layout, pane };
}

const LAYOUT_ITEMS: Readonly<Record<Exclude<PhoneItem, "calendar">, { id: BuiltInLayoutId; label: string }>> = {
  mind: { id: "mind", label: "Mind" },
  quests: { id: "quests", label: "Quests" },
  money: { id: "money", label: "Money" },
};

const ORDER: readonly PhoneItem[] = ["mind", "calendar", "quests", "money"];

/** The bottom bar's items, in order, without More. */
export function phoneDestinations(set: TileSet): PhoneDestination[] {
  const visible = visibleLayouts(set).map((meta) => meta.id);
  const out: PhoneDestination[] = [];
  for (const item of ORDER) {
    if (item === "calendar") {
      // Week first, whatever is on screen: the calendar is Week's front pane.
      const layout = ["week", "today", ...visible].find(
        (id) => visible.includes(id) && openPanes(arrangementOf(set, id, "compact").tree).includes("calendar"),
      );
      if (layout !== undefined) out.push({ item, label: "Calendar", layout, pane: "calendar" });
      continue;
    }
    const { id, label } = LAYOUT_ITEMS[item];
    if (visible.includes(id)) out.push({ item, label, layout: id, pane: null });
  }
  return out;
}

/**
 * The item that is on screen: the calendar whenever its pane is in front, else
 * the item whose layout is open. Null means what is open is under More.
 */
export function phoneCurrent(
  destinations: readonly PhoneDestination[],
  layout: LayoutId,
  front: PaneId | null,
): PhoneItem | null {
  if (front === "calendar" && destinations.some((to) => to.item === "calendar")) return "calendar";
  return destinations.find((to) => to.layout === layout && to.pane === null)?.item ?? null;
}

/**
 * What a press on an item opens. The view that is open already goes back to its
 * own first pane, so an item always answers: with the calendar brought into the
 * Mind and in front, Mind would do nothing otherwise.
 */
export function phonePress(set: TileSet, to: PhoneDestination): PhoneSpot {
  if (to.pane !== null || to.layout !== set.current) return { layout: to.layout, pane: to.pane };
  const panes = openPanes(arrangementOf(set, to.layout, "compact").tree);
  return { layout: to.layout, pane: panes.find((pane) => pane !== "calendar") ?? null };
}

/**
 * The layouts the bar has no item for, for More: Today, and the person's own.
 * Week is the calendar's item; any other layout the calendar had to borrow is
 * still listed under its own name.
 */
export function phoneOtherLayouts(set: TileSet, destinations: readonly PhoneDestination[]) {
  const taken = new Set(destinations.filter((to) => to.pane === null || to.layout === "week").map((to) => to.layout));
  return visibleLayouts(set).filter((meta) => !taken.has(meta.id));
}

/** The old app's first page, which stays as it is. */
export const OLD_APP = { title: "Old app", href: "/" } as const;

/**
 * The old pages under More: the ones every screen lists under Elsewhere, and
 * Inventory. Once each, whoever lists it.
 */
export const PHONE_OLD_PAGES: ReadonlyArray<{ title: string; href: string }> = [
  ...ELSEWHERE,
  { title: "Inventory", href: "/inventory" },
].filter((page, index, all) => page.href !== OLD_APP.href && all.findIndex((other) => other.href === page.href) === index);
