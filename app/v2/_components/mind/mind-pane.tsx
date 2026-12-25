"use client";

// The Mind pane: the board a person arranges.
//
// WHAT IT IS MADE OF. Regions on a 12 column grid (a wide pane) or stacked in
// reading order (a narrow one, and the phone): mind.css decides which from the
// pane's own container, so nothing here measures anything. Cards flow in order
// inside each region. A tray holds what nobody has placed yet.
//
// EVERY CHANGE IS ONE OP, through `useMindBoard().dispatch`, whether a drag, a
// menu or a key made it. Every drag has a menu path (WCAG 2.5.7): the card
// menu's "Move to..." and "Pile with..." sheets. Every change is said, in one
// sentence, through the Mind's context, and Undo (always on screen, 20 steps,
// never timing out) takes it back.
//
// ROOM VIEW (per device, from the context): type larger, the titles of private
// regions never reach the DOM at all, money cards are left out. Private regions
// open closed on every device, whatever was saved.
//
// It reads the desk's data and the Mind's context, and keeps its board in this
// browser's storage (use-mind-board.ts). Never a source, never a loader.

import "../../mind.css";

import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { mindKeyFor } from "@/app/lib/v2/mind/store";
import type { Card, CardRef, MindScreenData, MindSet, Region, RegionCols } from "@/app/lib/v2/mind/types";
import { placeStyle } from "@/app/lib/v2/view/look";
import { useDeskData } from "@/app/v2/_desk/desk-data-provider";
import type { PaneBody } from "@/app/v2/_desk/pane-body";
import { regionEmptyLine } from "@/app/v2/_desk/tutorial/empty";

import { ROOM_PRIVATE } from "@/app/lib/v2/view/room";
import { useMind, type MindFocus } from "./context";
import {
  MIND_COPY,
  UNDO_PRIVATE,
  cardCount,
  fileLabel,
  FIND_COPY,
  foundSentence,
  heldSentence,
  keptNote,
  regionMovedSentence,
  resizedSentence,
  regionOrderLabel,
  regionRowLabel,
  REGION_WIDTHS,
  movedSentence,
  unmutedSentence,
  pileCount,
  pileLabel,
  piledSentence,
  undidSentence,
  undoLabel,
} from "./copy";
import {
  REGION_COLS,
  applyOpChange,
  cardsIn,
  pileOf,
  readingOrder,
  refKey,
  regionPlaces,
  regionsInOrder,
  LOOSE_REGION,
  trayOf,
  linkOf,
  type MindOp,
} from "./engine";
import { focusCalendars, focusTasks, privateGroups } from "./calendar-marks";
import {
  PLAN_FOR_COPY,
  minuteLabel,
  planMinutes,
  snapMinute,
  type PlanFor,
} from "@/app/lib/v2/plan/plan-for";
import { useDayMaybe } from "../day-provider";
import { FindSheet } from "./find-sheet";
import { FACE_COPY, clockOf, faceOf, lightLevel, type CardFace } from "./faces";
import { flowAxisOf, useCardDrag, type DragSource, type DropTarget, type FlowAxis } from "./use-card-drag";
import { LIVE_COPY, showAll } from "./live-copy";
import { BoardFile, ReaderMissing, SourceNote, ThoughtNote } from "./live-parts";
import { useRegionDrag, type RegionTarget } from "./use-region-drag";
import { useBoardKnown, useMindBoard, type MindVia } from "./use-mind-board";
import { useThoughts } from "./use-thoughts";

export { MIND_COPY } from "./copy";

/** How long a sheet ignores taps after it opens: the tap that opened it must not choose in it. */
export const SHEET_GUARD_MS = 450;

/** How many things the tray shows before it is asked for the rest. */
export const TRAY_FIRST = 8;

// Loaded when a note is first opened: it brings the markdown reader with it.
// A piece of the page that does not arrive (offline, or a new version went live
// since) costs the reader, never the desk.
const NoteReader = lazy(() => import("./note-reader").catch(() => ({ default: ReaderMissing })));

/** The note a card's thing is, when it is one: what the reader opens. */
function noteOf(ref: CardRef): string | null {
  return ref.kind === "concern" || ref.kind === "note" || ref.kind === "idea" ? ref.path : null;
}

/** The Mind. Takes no option yet, so it ignores its `options`. */
export function MindPane() {
  const { mind, today } = useDeskData();
  if (mind === null) {
    return (
      <p className="v2-pane-note" data-mind-pane="">
        {MIND_COPY.needsLive}
      </p>
    );
  }
  // A pane per key: another account on this open page gets nothing of the last one.
  return <MindBoardView key={mindKeyFor(mind)} data={mind} now={today.input.now} />;
}

export const MIND_PANE_BODIES: Readonly<Record<string, PaneBody>> = {
  mind: MindPane,
};

// ------------------------------------------------------------------ board

type Sheet =
  | { kind: "move"; card: string }
  | { kind: "place"; ref: CardRef }
  | { kind: "pile"; card: string }
  | { kind: "link"; card: string; path: string }
  /** Where a missing card's note went. */
  | { kind: "find"; card: string };

/** Where a keyboard pick-up would drop the card, as it is moved with the arrows. */
interface Held {
  card: string;
  region: string;
  index: number;
}

/** Where the insertion line is drawn: before the card at `index` in `region` (index may be the end). */
interface Insertion {
  region: string;
  index: number;
  /** Which way the region's cards run, so the line is drawn between them, not across them. */
  axis: FlowAxis;
}

/** Where a drop on the board lands: a place in a region, a pile, or nowhere (put back). */
type Landing = { kind: "place"; region: string; index: number } | { kind: "pile"; onto: string } | null;

/**
 * The one reading of a drop on the board, shared by the drop itself and the
 * insertion line, so the line always shows where letting go puts the card.
 * Indexes count the region's top cards with the moving card left out. A drop
 * that would leave the card where it is lands nowhere.
 */
export function landingOf(set: MindSet, source: DragSource, target: DropTarget): Landing {
  if (target.kind === "stay" || target.kind === "slot" || target.kind === "later") return null;
  const moving = source.kind === "card" ? set.cards.find((c) => c.id === source.id) : undefined;
  let region: string;
  let index: number;
  if (target.kind === "region") {
    region = target.id;
    const others = cardsIn(set, region).filter((c) => c.id !== moving?.id);
    index = others.length;
  } else {
    const onto = set.cards.find((c) => c.id === target.id);
    if (onto === undefined) return null;
    const top = set.cards.find((c) => c.id === (onto.pile ?? onto.id)) ?? onto;
    if (target.place === "pile") return top.id === moving?.id ? null : { kind: "pile", onto: top.id };
    region = top.region;
    const others = cardsIn(set, region).filter((c) => c.id !== moving?.id);
    const at = others.findIndex((c) => c.id === top.id);
    if (at === -1) return null;
    index = target.place === "before" ? at : at + 1;
  }
  if (moving !== undefined && moving.pile === undefined && moving.region === region) {
    const now = cardsIn(set, region).findIndex((c) => c.id === moving.id);
    if (now === index) return null;
  }
  return { kind: "place", region, index };
}

/** Where the keyboard goes after a change, once the board is drawn again. */
type FocusTarget =
  | { kind: "card"; id: string }
  | { kind: "regionMenu"; id: string }
  | { kind: "trayItem"; key: string }
  | { kind: "undo" };

/** Whether room view hides this card: it sits in a private region, or it is money. */
export function cardIsSecret(set: MindSet, id: string): boolean {
  const card = set.cards.find((c) => c.id === id);
  if (card === undefined) return false;
  if (card.ref.kind === "money") return true;
  return set.regions.find((r) => r.id === card.region)?.private === true;
}

/**
 * Whether room view hides this waiting thing's name. Nothing in the tray sits
 * in a region yet, so a concern is private by its role: People always (it is
 * private by default), and any role a private region gathers. A concern the
 * source no longer knows is treated as private, and so is money.
 */
export function refIsSecret(set: MindSet, data: MindScreenData, ref: CardRef): boolean {
  if (ref.kind === "money") return true;
  // A group has the name of what it is linked to, so it is as private as that.
  if (ref.kind === "group") {
    return Object.keys(set.links).some(
      (path) => linkOf(set, data, path)?.group === ref.id && refIsSecret(set, data, { kind: "concern", path }),
    );
  }
  if (ref.kind !== "concern") return false;
  const role = data.concerns.find((c) => c.path === ref.path)?.role;
  if (role === undefined || role === "people") return true;
  return set.regions.some((r) => r.private && r.role === role);
}

/** A card's face as room view may show it: a private group's name and next task are not said. */
function roomFace(face: CardFace, ref: CardRef, data: MindScreenData, shut: ReadonlySet<string> | null): CardFace {
  if (shut === null || !face.groups.some((id) => shut.has(id))) return face;
  if (ref.kind === "group") return { ...face, title: ROOM_PRIVATE, lines: face.lines.slice(0, 1) };
  const names = new Set(data.groups.filter((group) => shut.has(group.id)).flatMap((group) => [group.name, group.nextTask]));
  return { ...face, lines: face.lines.map((line) => (names.has(line) ? ROOM_PRIVATE : line)) };
}

function mintRegionId(set: MindSet): string {
  const used = new Set(set.regions.map((r) => r.id));
  let n = set.regions.length + 1;
  while (used.has(`r${n}`)) n += 1;
  return `r${n}`;
}

let ideaSeq = 0;
function mintIdeaId(): string {
  ideaSeq += 1;
  return `idea-${Date.now().toString(36)}-${ideaSeq}`;
}

export function MindBoardView({ data: source, now }: { data: MindScreenData; now: string }) {
  const thoughts = useThoughts(source);
  const { data, live } = thoughts;
  const board = useMindBoard(data);
  const [reading, setReading] = useState<{ card: string; path: string } | null>(null);
  const [wholeTray, setWholeTray] = useState(false);
  const [find, setFind] = useState("");
  const { set } = board;
  const boardKnown = useBoardKnown(data);
  const { focus, setFocus, room, setRoom, provided, say: sayRaw, setPlanDrop, setUndoStep } = useMind();
  const day = useDayMaybe();
  const say = useCallback((text: string) => sayRaw?.(text), [sayRaw]);
  const [menu, setMenu] = useState<string | null>(null);
  const [regionMenu, setRegionMenu] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [naming, setNaming] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [openPrivate, setOpenPrivate] = useState<ReadonlySet<string>>(new Set());
  const [focusAfter, setFocusAfter] = useState<FocusTarget | null>(null);
  /**
   * The last thing a drop said that is not a change on the board (a plan on
   * the sample, a refusal), shown in the bar: the live region alone is heard,
   * not seen. A plan carries the task, so it can be taken back.
   */
  const [notice, setNotice] = useState<{
    text: string;
    plan?: { taskId: string; title: string };
    /** Undo is offered beside the words (a swipe, easily made by mistake). */
    undo?: boolean;
    /** Whether room view was on when it was said. */
    room: boolean;
  } | null>(null);
  // Words from outside room view may name a private thing: they are not shown in it.
  const noticeShown = notice !== null && (!room || notice.room) ? notice : null;
  const root = useRef<HTMLDivElement>(null);
  // The pick-up as last drawn, for a blur that fires while the board redraws.
  const heldNow = useRef<Held | null>(null);
  useLayoutEffect(() => {
    heldNow.current = held;
  }, [held]);

  // The groups room view names nowhere, so no open card that shares one may.
  const shut = useMemo(() => (room ? privateGroups(set, data) : null), [room, set, data]);
  const faceFor = useCallback(
    (ref: CardRef) => roomFace(faceOf(ref, set, data, now), ref, data, shut),
    [set, data, now, shut],
  );
  const faces = useMemo(() => {
    const out = new Map<string, CardFace>();
    for (const card of set.cards) out.set(card.id, faceFor(card.ref));
    return out;
  }, [set, faceFor]);
  // The look's light levels, from when each concern's note was touched.
  const lightOf = useCallback(
    (card: Card) => {
      if (card.ref.kind !== "concern") return null;
      const path = card.ref.path;
      const concern = data.concerns.find((c) => c.path === path);
      return concern === undefined ? null : lightLevel(concern.touchedAt, now);
    },
    [data, now],
  );
  const titleOf = useCallback(
    (id: string) => faces.get(id)?.title ?? "card",
    [faces],
  );
  const regionName = useCallback(
    (id: string) => set.regions.find((r) => r.id === id)?.name ?? id,
    [set.regions],
  );
  const fullTray = useMemo(() => trayOf(set, data), [set, data]);
  // Room view never names a private thing, the tray included.
  const tray = useMemo(
    () => (room ? fullTray.filter((ref) => boardKnown && !refIsSecret(set, data, ref)) : fullTray),
    [room, boardKnown, fullTray, set, data],
  );
  // Several hundred notes can wait here: the first few, and a way to the rest.
  const trayShown = useMemo(() => {
    const word = find.trim().toLowerCase();
    if (tray.length <= TRAY_FIRST) return tray;
    if (word !== "") return tray.filter((ref) => faceFor(ref).title.toLowerCase().includes(word));
    if (wholeTray) return tray;
    // The newest thoughts first: one just put down is seen to have landed.
    const thought: CardRef[] = tray.filter((ref) => ref.kind === "idea").slice(-TRAY_FIRST / 2).reverse();
    // Then the groups with something open, then the notes touched last: a thing
    // that came in today is not at the far end of everything that waits.
    const open = new Set(data.groups.filter((group) => group.openCount > 0).map((group) => group.id));
    const touched = new Map(data.concerns.map((concern) => [concern.path, Date.parse(concern.touchedAt ?? "") || 0]));
    const rank = (ref: CardRef) =>
      ref.kind === "group" ? (open.has(ref.id) ? Infinity : -1) : ref.kind === "concern" ? (touched.get(ref.path) ?? 0) : 0;
    const rest = tray.filter((ref) => !thought.includes(ref)).map((ref) => ({ ref, rank: rank(ref) }));
    rest.sort((a, b) => (a.rank === b.rank ? 0 : b.rank > a.rank ? 1 : -1));
    return [...thought, ...rest.map((entry) => entry.ref)].slice(0, TRAY_FIRST);
  }, [tray, find, wholeTray, data, faceFor]);
  const regions = useMemo(() => regionsInOrder(set), [set]);
  // What was muted, so it can be unmuted after a reload (Undo alone forgets).
  // Room view never names a private one.
  const mutedShown = useMemo(
    () =>
      set.muted
        .filter((path) => !(room && (!boardKnown || refIsSecret(set, data, { kind: "concern", path }))))
        .map((path) => ({ path, title: data.concerns.find((c) => c.path === path)?.title ?? path })),
    [set, data, room, boardKnown],
  );
  const places = useMemo(() => regionPlaces(set), [set]);
  /** Whether room view hides a card on the board just now. */
  const hidden = useCallback((id: string) => room && cardIsSecret(set, id), [room, set]);

  /** Whether a region's cards are on screen: private ones open closed, whatever was saved. */
  const isOpen = useCallback(
    (region: Region) => (region.private ? openPrivate.has(region.id) : !region.collapsed),
    [openPrivate],
  );

  // ---------------------------------------------------------- the one dispatch

  /** Makes one change. The sentence said for it, or null when nothing changed. */
  const run = useCallback(
    (op: MindOp, via: MindVia): string | null => {
      const refuse = (text: string) => {
        say(text);
        setNotice({ text, room });
        return null;
      };
      // Its cards would be filed in loose, where room view names them.
      if (op.type === "regionRemove" && set.regions.some((r) => r.id === op.region && r.private) && cardsIn(set, op.region).length > 0)
        return refuse(MIND_COPY.privateKeeps);
      const change = applyOpChange(set, op);
      const next = change.set;
      if (next === set) {
        if (change.refused === "cap") return refuse(MIND_COPY.full);
        if (op.type === "move") say(MIND_COPY.putBack);
        return null;
      }
      // The keyboard follows a change only when it was on the board when the
      // change was made (a key, a menu, a sheet), decided now, before the
      // board is drawn again and the element it was on may be gone.
      const keep = root.current?.contains(document.activeElement) ?? false;
      let target: FocusTarget | null = null;
      // Every card this op names, as it was and as it is: if any of them is
      // one room view hides, the step is secret (Undo never names it there).
      const named: string[] = [];
      if ("card" in op) named.push(op.card);
      if ("onto" in op && op.onto !== undefined) named.push(op.onto);
      if (op.type === "repoint") named.push(next.cards.find((c) => refKey(c.ref) === `concern:${op.path}`)?.id ?? op.card);
      const placed =
        op.type === "move"
          ? next.cards.find((c) => c.id === op.card)
          : op.type === "place"
            ? next.cards.find((c) => refKey(c.ref) === refKey(op.ref))
            : undefined;
      if (placed) named.push(placed.id);
      const secret =
        named.some((id) => cardIsSecret(set, id) || cardIsSecret(next, id)) ||
        (op.type === "place" && refIsSecret(set, data, op.ref)) ||
        (op.type === "unmute" && refIsSecret(set, data, { kind: "concern", path: op.path }));
      // In room view a secret step is said without its names.
      const shown = (title: string) => (room && secret ? MIND_COPY.privateCard : title);
      let label = "";
      let sentence = "";
      if (op.type === "move" || op.type === "place") {
        const title = placed ? faceOf(placed.ref, next, data, now).title : "card";
        if (op.type === "place" && op.onto !== undefined) {
          label = `piled ${title}`;
          sentence = piledSentence(shown(title), shown(titleOf(op.onto)));
        } else {
          const list = cardsIn(next, op.region);
          const at = list.findIndex((c) => c.id === placed?.id) + 1;
          label = `moved ${title}`;
          sentence = movedSentence(shown(title), regionName(op.region), at, list.length);
        }
        if (placed) target = { kind: "card", id: placed.pile ?? placed.id };
      } else if (op.type === "pile") {
        label = `piled ${titleOf(op.card)}`;
        sentence = piledSentence(shown(titleOf(op.card)), shown(titleOf(op.onto)));
        // A piled card is drawn inside its pile's top card: the keyboard goes there.
        const root = next.cards.find((c) => c.id === op.card)?.pile ?? op.onto;
        target = { kind: "card", id: root };
      } else if (op.type === "unpile") {
        label = `took ${titleOf(op.card)} out of its pile`;
        sentence = `Took ${shown(titleOf(op.card))} out of its pile.`;
        target = { kind: "card", id: op.card };
      } else if (op.type === "mute") {
        const muted = set.cards.find((c) => c.id === op.card);
        // The engine mutes concerns only; any other card goes back to the tray.
        if (muted !== undefined && muted.ref.kind !== "concern") {
          label = `put ${titleOf(op.card)} back in the tray`;
          sentence = `Put ${shown(titleOf(op.card))} back in the tray.`;
        } else {
          label = `muted ${titleOf(op.card)}`;
          sentence = `Muted ${shown(titleOf(op.card))}.`;
        }
        target = { kind: "undo" };
      } else if (op.type === "regionAdd") {
        label = `made ${op.name}`;
        sentence = `Made the region ${op.name}.`;
        // The engine names the region from its name, so the new one is found on the next board.
        const made = next.regions.find((r) => !set.regions.some((o) => o.id === r.id));
        if (made !== undefined) target = { kind: "regionMenu", id: made.id };
      } else if (op.type === "link") {
        label = op.group === null ? "cleared a link" : "linked a group";
        sentence = op.group === null ? "Link cleared." : "Group linked.";
        const linked = set.cards.find((c) => c.ref.kind === "concern" && c.ref.path === op.path);
        if (linked !== undefined) target = { kind: "card", id: linked.id };
      } else if (op.type === "repoint") {
        const title = data.concerns.find((c) => c.path === op.path)?.title ?? titleOf(op.card);
        label = `found ${title}`;
        sentence = foundSentence(shown(title));
        target = { kind: "card", id: named[named.length - 1] };
      } else if (op.type === "trayAdd") {
        label = "put a thought down";
        sentence = "Put down, in the tray.";
      } else if (op.type === "unmute") {
        const title = data.concerns.find((c) => c.path === op.path)?.title ?? "it";
        const name = room && refIsSecret(set, data, { kind: "concern", path: op.path }) ? MIND_COPY.privateCard : title;
        label = `unmuted ${title}`;
        sentence = unmutedSentence(name);
      } else if (op.type === "remove") {
        label = `removed ${titleOf(op.card)}`;
        sentence = `Removed ${shown(titleOf(op.card))} from the board.`;
        target = { kind: "undo" };
      } else if (op.type === "regionRemove") {
        const name = regionName(op.region);
        label = `took away ${name}`;
        sentence = `Took away ${name}. Its cards are in loose.`;
        target = { kind: "undo" };
      } else if (op.type === "regionRename") {
        label = `renamed ${regionName(op.region)}`;
        sentence = `Renamed ${regionName(op.region)} to ${op.name.trim()}.`;
        target = { kind: "regionMenu", id: op.region };
      } else if (op.type === "regionPlace" || op.type === "regionOrder") {
        const name = regionName(op.region);
        const at = regionsInOrder(next).findIndex((r) => r.id === op.region) + 1;
        label = `moved ${name}`;
        sentence = regionMovedSentence(name, at, next.regions.length);
        target = { kind: "regionMenu", id: op.region };
      } else if (op.type === "regionResize") {
        const name = regionName(op.region);
        label = `resized ${name}`;
        sentence = resizedSentence(name, op.cols);
        target = { kind: "regionMenu", id: op.region };
      } else {
        const name = regionName(op.region);
        label = `changed ${name}`;
        sentence = `Changed ${name}.`;
        target = { kind: "regionMenu", id: op.region };
      }
      if (!board.dispatch(op, label, via, secret)) return refuse(MIND_COPY.changedElsewhere);
      setNotice(null);
      say(sentence);
      if (keep && target !== null) setFocusAfter(target);
      return sentence;
    },
    [set, data, now, room, board, say, titleOf, regionName],
  );

  const undo = useCallback(
    (via: MindVia | "button") => {
      const keep = root.current?.contains(document.activeElement) ?? false;
      const step = board.undo(via);
      if (step !== null) {
        // The card the keyboard was on may be drawn somewhere else now.
        if (keep) setFocusAfter({ kind: "undo" });
        say(undidSentence(room && step.secret ? UNDO_PRIVATE : step.label));
        setNotice((old) => (old?.plan !== undefined ? old : null));
      } else if (board.changedElsewhere || board.undoLabel !== null) {
        say(MIND_COPY.undoElsewhere);
        setNotice({ text: MIND_COPY.undoElsewhere, room });
      }
    },
    [board, say, room],
  );

  // After a change, the keyboard lands where the change is, once it is drawn:
  // the card that moved (or the top of its pile), the region that changed, the
  // tray item a sheet was opened for. When that is not on screen (muted,
  // hidden by room view, in a closed region) it lands on Undo, which always is.
  // One shot per change: a later redraw never pulls the keyboard back. And
  // only when the change dropped the keyboard: a button still on screen (Close
  // region) keeps it.
  useEffect(() => {
    if (focusAfter === null) return;
    const board = root.current;
    if (board === null) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && board.contains(active)) return;
    const find = (selector: string, key: string, value: string) =>
      [...board.querySelectorAll<HTMLElement>(selector)].find((el) => el.dataset[key] === value);
    let element: HTMLElement | null | undefined = null;
    if (focusAfter.kind === "card") element = find("[data-mind-card]", "mindCard", focusAfter.id);
    else if (focusAfter.kind === "regionMenu")
      element = find("[data-mind-region-menu]", "mindRegionMenu", focusAfter.id);
    else if (focusAfter.kind === "trayItem")
      element = find("[data-mind-tray-item]", "mindTrayItem", focusAfter.key)?.querySelector("button");
    (element ?? board.querySelector<HTMLElement>("[data-mind-undo]"))?.focus();
  }, [focusAfter]);

  /** Close the sheet, and give the keyboard back to what opened it. */
  const closeSheet = useCallback(() => {
    if (sheet === null) return;
    setSheet(null);
    setFocusAfter(sheet.kind === "place" ? { kind: "trayItem", key: refKey(sheet.ref) } : { kind: "card", id: sheet.card });
  }, [sheet]);

  // ------------------------------------------------------------------ drops

  /**
   * The task a held card would plan: a concern's linked group's next task, or
   * a group's own. By id only (MindGroup.nextTaskId), never by its title.
   */
  const taskOf = useCallback(
    (source: DragSource): { taskId: string | null; title: string; group: string } | null => {
      const ref = source.kind === "card" ? set.cards.find((c) => c.id === source.id)?.ref : source.ref;
      if (ref === undefined) return null;
      let groupId: string | null = null;
      if (ref.kind === "group") groupId = ref.id;
      else if (ref.kind === "concern") groupId = linkOf(set, data, ref.path)?.group ?? null;
      const group = groupId === null ? undefined : data.groups.find((g) => g.id === groupId);
      if (group === undefined || group.nextTask === null) return null;
      const name = shut?.has(group.id) ? ROOM_PRIVATE : group.name;
      return { taskId: group.nextTaskId ?? null, title: shut?.has(group.id) ? ROOM_PRIVATE : group.nextTask, group: name };
    },
    [set, data, shut],
  );

  /**
   * What letting go over a calendar slot or a later pane would do: the plan,
   * or the reason nothing happens. Only the sample plans (its notice says
   * nothing is saved); a source of the person's own refuses until stage 4.
   */
  const planOf = useCallback(
    (
      source: DragSource,
      target: Extract<DropTarget, { kind: "slot" | "later" }>,
    ): { plan: PlanFor | null; label: string } => {
      if (target.kind === "later") {
        const label =
          target.pane === "done"
            ? PLAN_FOR_COPY.finish
            : target.pane === "day"
              ? PLAN_FOR_COPY.otherDay
              : PLAN_FOR_COPY.notToday;
        return { plan: null, label };
      }
      const found = taskOf(source);
      if (found === null || day === null || day.canPlan === undefined) return { plan: null, label: PLAN_FOR_COPY.noTask };
      // A linked group whose next task the day does not hold says so by name:
      // it has a task, so "link a group" would be wrong.
      if (found.taskId === null || !day.canPlan(found.taskId)) {
        return { plan: null, label: PLAN_FOR_COPY.notInDay(found.group) };
      }
      const task = { taskId: found.taskId, title: found.title };
      const candidate = day.data.input.candidates.find((c) => c.id === task.taskId);
      const minutes = planMinutes(candidate);
      const minute = snapMinute(target.minute, target.fromMinute, target.toMinute, minutes);
      const label = PLAN_FOR_COPY.verb(minuteLabel(minute), minutes);
      if (data.sample !== true) return { plan: null, label: PLAN_FOR_COPY.notSample };
      return { plan: { taskId: task.taskId, title: task.title, date: target.date, minute, minutes }, label };
    },
    [taskOf, day, data.sample],
  );

  const onDrop = useCallback(
    (source: DragSource, target: DropTarget) => {
      if (target.kind === "slot" || target.kind === "later") {
        const { plan, label } = planOf(source, target);
        const line = plan === null ? null : (day?.onPlanFor?.(plan) ?? null);
        say(line ?? label);
        setNotice(
          line !== null && plan !== null
            ? { text: line, plan: { taskId: plan.taskId, title: plan.title }, room }
            : { text: label, room },
        );
        return;
      }
      const landing = landingOf(set, source, target);
      if (landing === null) {
        say(MIND_COPY.putBack);
        return;
      }
      if (landing.kind === "pile") {
        const top = set.cards.find((c) => c.id === landing.onto);
        if (top === undefined) return;
        if (source.kind === "card") run({ type: "pile", card: source.id, onto: top.id }, "drag");
        else run({ type: "place", ref: source.ref, region: top.region, index: top.index + 1, onto: top.id }, "drag");
        return;
      }
      if (source.kind === "card") run({ type: "move", card: source.id, region: landing.region, index: landing.index }, "drag");
      else run({ type: "place", ref: source.ref, region: landing.region, index: landing.index }, "drag");
    },
    [set, run, planOf, day, say, room],
  );

  /** A card swiped to the left is muted, as from its menu, with Undo beside the words. */
  const onSwipe = useCallback(
    (id: string) => {
      const line = run({ type: "mute", card: id }, "drag");
      if (line !== null) setNotice({ text: line, undo: true, room });
    },
    [run, room],
  );

  const { drag, swipe, sourceProps } = useCardDrag(onDrop, onSwipe);

  const onRegionDrop = useCallback(
    (region: string, to: RegionTarget | null) => {
      if (to === null) say(MIND_COPY.putBack);
      else if (to.kind === "cell") run({ type: "regionPlace", region, col: to.col, row: to.row }, "drag");
      else if (to.kind === "order") run({ type: "regionOrder", region, index: to.index }, "drag");
      else run({ type: "regionResize", region, cols: to.cols }, "drag");
    },
    [run, say],
  );
  const { drag: regionDrag, handleProps } = useRegionDrag(regions, onRegionDrop);
  /** What letting go of the held region will do. */
  const regionVerb = (): string => {
    const to = regionDrag?.target ?? null;
    if (to === null || regionDrag === null) return MIND_COPY.putBack;
    if (to.kind === "cols") return REGION_WIDTHS[to.cols];
    if (to.kind === "order") {
      const next = regions.filter((r) => r.id !== regionDrag.region)[to.index];
      return regionOrderLabel(next?.name ?? null);
    }
    const rows = [...new Set(regions.map((r) => r.row))].sort((a, b) => a - b);
    const at = rows.indexOf(to.row);
    return regionRowLabel(at === -1 ? rows.length + 1 : at + 1, rows.length);
  };

  // The calendar draws where a held card would be planned, and the words for it.
  const slotTarget = drag?.target?.kind === "slot" || drag?.target?.kind === "later" ? drag.target : null;
  const dropSource = drag?.source ?? null;
  useEffect(() => {
    if (setPlanDrop === undefined) return;
    if (slotTarget === null || dropSource === null || slotTarget.kind !== "slot") {
      setPlanDrop(null);
      return;
    }
    const { plan, label } = planOf(dropSource, slotTarget);
    const minutes = plan?.minutes ?? planMinutes(undefined);
    const minute = plan?.minute ?? snapMinute(slotTarget.minute, slotTarget.fromMinute, slotTarget.toMinute, minutes);
    setPlanDrop({ date: slotTarget.date, minute, minutes, label, refused: plan === null });
  }, [slotTarget, dropSource, planOf, setPlanDrop]);
  useEffect(() => () => setPlanDrop?.(null), [setPlanDrop]);

  /** Which way a region's cards run on screen just now (one column runs down). */
  const axisIn = (region: string): FlowAxis => {
    const el = [...(root.current?.querySelectorAll<HTMLElement>("[data-mind-region]") ?? [])].find(
      (r) => r.dataset.mindRegion === region,
    );
    return flowAxisOf(el?.querySelector(":scope > ol.v2-mind-cards") ?? null);
  };

  /** Where the insertion line is: from a live drag, or from a keyboard pick-up. */
  const insertion: Insertion | null = useMemo(() => {
    if (held !== null) return { region: held.region, index: held.index, axis: axisIn(held.region) };
    const target = drag?.target;
    if (!target || drag === null) return null;
    const landing = landingOf(set, drag.source, target);
    if (landing === null || landing.kind === "pile") return null;
    const axis = target.kind === "card" && target.axis !== undefined ? target.axis : axisIn(landing.region);
    return { region: landing.region, index: landing.index, axis };
    // axisIn reads the drawn board, which is what changes with `set` and the pane's width.
  }, [held, drag, set]);

  // --------------------------------------------------------------- keyboard

  const order = useMemo(() => readingOrder(set), [set]);

  /** The next place for a held card: one step along its region, then into the next or previous one. */
  /**
   * The regions a held card can go into from the keyboard: only those whose
   * cards are on screen. A closed or private region (and one room view hides)
   * would swallow the card where no line can be drawn.
   */
  const reachable = useMemo(
    () => regions.filter((r) => isOpen(r) && !(room && r.private)),
    [regions, isOpen, room],
  );
  const step = useCallback(
    (from: Held, by: -1 | 1): Held => {
      const count = cardsIn(set, from.region).filter((c) => c.id !== from.card).length;
      const index = from.index + by;
      if (index >= 0 && index <= count) return { ...from, index };
      const at = reachable.findIndex((r) => r.id === from.region);
      const next = at === -1 ? undefined : reachable[at + by];
      if (next === undefined) return from;
      const nextCount = cardsIn(set, next.id).filter((c) => c.id !== from.card).length;
      return { ...from, region: next.id, index: by === 1 ? 0 : nextCount };
    },
    [set, reachable],
  );
  /** Say where a held card would now drop: "Over making, 2 of 4." */
  const sayHeld = useCallback(
    (to: Held) => {
      const count = cardsIn(set, to.region).filter((c) => c.id !== to.card).length + 1;
      say(heldSentence(regionName(to.region), to.index + 1, count));
    },
    [set, say, regionName],
  );

  const onCardKey = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>, card: Card) => {
      if (event.target !== event.currentTarget) return;
      const key = event.key;
      if (held !== null && held.card === card.id) {
        if (key === " " || key === "Spacebar") {
          event.preventDefault();
          heldNow.current = null;
          setHeld(null);
          run({ type: "move", card: card.id, region: held.region, index: held.index }, "keyboard");
        } else if (key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          heldNow.current = null;
          setHeld(null);
          say(MIND_COPY.cancelled);
        } else if (key === "ArrowLeft" || key === "ArrowUp" || key === "ArrowRight" || key === "ArrowDown") {
          event.preventDefault();
          const to = step(held, key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1);
          setHeld(to);
          if (to === held) say(MIND_COPY.edge);
          else sayHeld(to);
        }
        return;
      }
      if (key === " " || key === "Spacebar") {
        event.preventDefault();
        const top = card.pile === undefined ? card : set.cards.find((c) => c.id === card.pile) ?? card;
        const index = cardsIn(set, top.region).findIndex((c) => c.id === top.id);
        setHeld({ card: card.id, region: top.region, index: Math.max(0, index) });
        say(MIND_COPY.picked);
      } else if (key === "m") {
        event.preventDefault();
        setSheet({ kind: "move", card: card.id });
      } else if (key === "p") {
        event.preventDefault();
        // Only onto a card on screen: never into a closed or private region.
        const open = new Set(reachable.map((r) => r.id));
        const at = order.findIndex((c) => c.id === (card.pile ?? card.id));
        const next = order.slice(at + 1).find((c) => c.id !== card.id && !hidden(c.id) && open.has(c.region));
        if (next !== undefined) run({ type: "pile", card: card.id, onto: next.id }, "keyboard");
        else say(MIND_COPY.nothingToPile);
      } else if (key === "Enter" && card.ref.kind === "concern") {
        event.preventDefault();
        toggleFocus(card);
      }
    },
    // toggleFocus is stable enough: it reads only `focus` and faces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [held, set, order, run, say, step, sayHeld, reachable, focus, faces, hidden],
  );

  const onBoardKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const typing = (event.target as Element).closest("input, textarea");
    if (typing) return;
    if (event.key === "z" && !event.metaKey && !event.ctrlKey && held === null) {
      event.preventDefault();
      undo("keyboard");
    } else if (event.key === "Escape") {
      if (sheet !== null) closeSheet();
      else if (menu !== null || regionMenu !== null) {
        // Back to what opened it, when the keyboard was inside the menu.
        setFocusAfter(menu !== null ? { kind: "card", id: menu } : { kind: "regionMenu", id: regionMenu as string });
        setMenu(null);
        setRegionMenu(null);
      } else if (focus !== null) setFocus(null);
    }
  };

  // ------------------------------------------------------------------ focus

  const focusOn = useCallback(
    (card: Card, path: string): MindFocus => {
      const groups = faces.get(card.id)?.groups ?? [];
      return {
        path,
        groups,
        calendars: focusCalendars(groups, data),
        tasks: focusTasks(groups, data, day?.data.tags ?? {}, day?.data.groupIds),
      };
    },
    [faces, data, day?.data.tags, day?.data.groupIds],
  );

  function toggleFocus(card: Card) {
    if (card.ref.kind !== "concern") return;
    const path = card.ref.path;
    setFocus(focus?.path === path ? null : focusOn(card, path));
  }

  // A focus lives as long as its card is on screen. Muted, piled, filed into a
  // closed region or hidden by room view, it would leave everything else dimmed
  // with nothing lit. While it lives it follows the board and the data: a link
  // changed, a task that came with a refresh.
  useEffect(() => {
    if (focus === null) return;
    const card = set.cards.find(
      (c) => c.ref.kind === "concern" && c.ref.path === focus.path && c.pile === undefined,
    );
    const region = card === undefined ? undefined : set.regions.find((r) => r.id === card.region);
    const drawn = region !== undefined && isOpen(region) && !(room && (region.private || !boardKnown));
    const next = card === undefined || !drawn ? null : focusOn(card, focus.path);
    if (JSON.stringify(next) !== JSON.stringify(focus)) setFocus(next);
  }, [focus, set, isOpen, room, boardKnown, focusOn, setFocus]);

  const onBoardClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (target.closest("[data-mind-card], [data-mind-tray-item], button, input, [role='dialog']")) return;
    if (focus !== null) setFocus(null);
    setMenu(null);
    setRegionMenu(null);
  };

  // ------------------------------------------------------------------ parts

  const draggingId =
    drag === null ? null : drag.source.kind === "card" ? drag.source.id : drag.source.key;
  const pileTarget = drag?.target?.kind === "card" && drag.target.place === "pile" ? drag.target.id : null;
  const regionTarget = drag?.target?.kind === "region" ? drag.target.id : null;

  const renderCard = (
    card: Card,
    regionPrivate: boolean,
    line: LineAt | null = null,
    axis: FlowAxis = "y",
  ): ReactNode => {
    const face = faces.get(card.id);
    if (face === undefined) return null;
    if (room && card.ref.kind === "money") return null;
    const pile = pileOf(set, card.id).filter((c) => !(room && c.ref.kind === "money"));
    const focused = focus !== null && card.ref.kind === "concern" && card.ref.path === focus.path;
    const dimmed = focus !== null && !focused;
    const lifted = draggingId === card.id;
    const style: CSSProperties & Record<string, string> = {};
    if (face.color !== null) style["--v2-mind-dot"] = face.color;
    const isHeld = held?.card === card.id;
    const swiped = swipe !== null && swipe.id === card.id ? swipe : null;
    if (swiped !== null) style.transform = `translateX(${swiped.dx}px)`;
    return (
      <li
        key={card.id}
        className="v2-mind-card"
        data-mind-card={card.id}
        data-state={face.state}
        data-kind={card.ref.kind}
        data-size={card.size}
        data-tinted={face.color !== null ? "" : undefined}
        data-light={lightOf(card) ?? undefined}
        data-focused={focused ? "" : undefined}
        data-dimmed={dimmed ? "" : undefined}
        data-lifted={lifted ? "" : undefined}
        data-held={isHeld ? "" : undefined}
        data-pile-target={pileTarget === card.id ? "" : undefined}
        data-swiping={swiped !== null ? "" : undefined}
        tabIndex={0}
        aria-roledescription="card"
        aria-keyshortcuts="Space m p Enter"
        style={style}
        onKeyDown={(event) => onCardKey(event, card)}
        onBlur={(event) => {
          // A pick-up left by Tab (or a click elsewhere) is put back where it was.
          if (heldNow.current?.card !== card.id) return;
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          heldNow.current = null;
          setHeld(null);
          say(MIND_COPY.cancelled);
        }}
        onClick={() => toggleFocus(card)}
        {...sourceProps({ kind: "card", id: card.id })}
      >
        {line !== null ? <InsertLine at={line} axis={axis} /> : null}
        {swiped !== null ? (
          <span className="v2-mind-swipe" data-ready={swiped.ready ? "" : undefined} aria-hidden="true">
            <span>{card.ref.kind === "concern" ? MIND_COPY.mute : MIND_COPY.toTray}</span>
            {swiped.ready ? <span>{MIND_COPY.swipeReady}</span> : null}
          </span>
        ) : null}
        <div className="v2-mind-card-head">
          {face.color !== null ? <span className="v2-mind-dot" aria-hidden="true" /> : null}
          <h4 className="v2-mind-card-title">{face.title}</h4>
          <button
            type="button"
            className="v2-mind-more"
            aria-label={`${MIND_COPY.cardMenu}: ${face.title}`}
            aria-expanded={menu === card.id}
            onClick={(event) => {
              event.stopPropagation();
              setMenu(menu === card.id ? null : card.id);
            }}
          >
            <span aria-hidden="true">{"\u22EF"}</span>
          </button>
        </div>
        {face.lines.map((line, i) => (
          <p key={i} className="v2-mind-card-line">
            {line}
          </p>
        ))}
        {face.linkedBy === "name" ? <p className="v2-mind-card-tag">{FACE_COPY.linkedByName}</p> : null}
        {face.state === "unread" && card.ref.kind !== "group" ? (
          <p className="v2-mind-card-tag">
            {data.vaultReadAt === null
              ? MIND_COPY.unreadNever
              : `${MIND_COPY.unreadSince} ${clockOf(data.vaultReadAt)}`}
          </p>
        ) : null}
        {pile.length > 0 ? (
          <div className="v2-mind-pile">
            <p className="v2-mind-card-tag">{pileCount(pile.length)}</p>
            <ul>
              {pile.map((member) => (
                <li key={member.id} data-mind-pile-member={member.id}>
                  {faces.get(member.id)?.title}
                  <button
                    type="button"
                    className="v2-mind-link-button"
                    onClick={(event) => {
                      event.stopPropagation();
                      run({ type: "unpile", card: member.id }, "menu");
                    }}
                  >
                    {MIND_COPY.unpile}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {pileTarget === card.id ? (
          <span className="v2-mind-verb" aria-hidden="true">
            {pileLabel(face.title)}
          </span>
        ) : null}
        {menu === card.id ? (
          <CardMenu
            card={card}
            face={face}
            regionPrivate={regionPrivate}
            opens={live && noteOf(card.ref) !== null}
            tasks={live && face.groups.length > 0 ? `/tasks?group=${encodeURIComponent(face.groups[0])}` : null}
            onChoose={(choice) => {
              setMenu(null);
              const path = noteOf(card.ref);
              if (choice === "open" && path !== null) setReading({ card: card.id, path });
              else if (choice === "move") setSheet({ kind: "move", card: card.id });
              else if (choice === "pile") setSheet({ kind: "pile", card: card.id });
              else if (choice === "unpile") run({ type: "unpile", card: card.id }, "menu");
              else if (choice === "mute") run({ type: "mute", card: card.id }, "menu");
              else if (choice === "find") setSheet({ kind: "find", card: card.id });
              else if (choice === "remove") run({ type: "remove", card: card.id }, "menu");
              else if (choice === "link" && card.ref.kind === "concern")
                setSheet({ kind: "link", card: card.id, path: card.ref.path });
              else if (choice === "keep" && card.ref.kind === "concern") {
                const link = linkOf(set, data, card.ref.path);
                if (link !== null) run({ type: "link", path: card.ref.path, group: link.group }, "menu");
              }
            }}
          />
        ) : null}
      </li>
    );
  };

  const renderCards = (region: Region): ReactNode => {
    const list = cardsIn(set, region.id);
    const line = insertion !== null && insertion.region === region.id ? insertion.index : -1;
    // The moving card stays where it is drawn (so keyboard focus stays on it)
    // but takes no slot: the line's index counts the other cards only.
    const moving = held?.card ?? (drag?.source.kind === "card" ? drag.source.id : null);
    // The line is drawn on the edge of a card (or inside the empty note), out
    // of the flow, so showing it never moves anything: a line that took a row
    // pushed the region under the pointer away, and the target flickered.
    const others = list.filter((card) => card.id !== moving);
    const axis = insertion?.axis ?? "y";
    const lineOn = new Map<string, LineAt>();
    if (line !== -1 && others.length > 0) {
      if (line < others.length) lineOn.set(others[line].id, "before");
      else lineOn.set(others[others.length - 1].id, "after");
    }
    if (list.length === 0) {
      return (
        <p className="v2-mind-empty">
          {regionEmptyLine(region, data)}
          {line !== -1 ? <InsertLine at="after" /> : null}
        </p>
      );
    }
    return (
      <ol className="v2-mind-cards">
        {list.map((card) => renderCard(card, region.private, lineOn.get(card.id) ?? null, axis))}
      </ol>
    );
  };

  const renderRegion = (region: Region): ReactNode => {
    const open = isOpen(region);
    const count = cardsIn(set, region.id).length;
    const hideTitles = room && (region.private || !boardKnown);
    // Where it is drawn on the wide grid (regionPlaces: no overlap, reading order).
    const place = places.get(region.id) ?? { col: region.col, row: region.row, cols: region.cols };
    const style = {
      ...placeStyle(region.id),
      "--v2-mind-col": String(place.col),
      "--v2-mind-row": String(place.row),
      "--v2-mind-span": String(place.cols),
    } as CSSProperties;
    const toggle = () => {
      if (region.private) {
        setOpenPrivate((old) => {
          const next = new Set(old);
          if (next.has(region.id)) next.delete(region.id);
          else next.add(region.id);
          return next;
        });
      } else {
        run({ type: "regionCollapse", region: region.id, collapsed: open }, "menu");
      }
    };
    return (
      <section
        key={region.id}
        className="v2-mind-region"
        data-mind-region={region.id}
        data-private={region.private ? "" : undefined}
        data-open={open ? "" : undefined}
        data-drop-target={regionTarget === region.id ? "" : undefined}
        data-region-held={regionDrag?.region === region.id ? "" : undefined}
        aria-label={region.name}
        style={style}
      >
        <header className="v2-mind-region-head" {...handleProps(region.id, "move")}>
          {renaming === region.id ? (
            <NewRegionField
              initial={region.name}
              label={MIND_COPY.rename}
              onDone={(name) => {
                setRenaming(null);
                if (name !== null && name !== region.name) run({ type: "regionRename", region: region.id, name }, "menu");
                else setFocusAfter({ kind: "regionMenu", id: region.id });
              }}
            />
          ) : (
            <h3 className="v2-mind-region-name">{region.name}</h3>
          )}
          <span className="v2-mind-region-count">{cardCount(count)}</span>
          {regionTarget === region.id ? (
            <span className="v2-mind-verb" aria-hidden="true">
              {fileLabel(region.name)}
            </span>
          ) : null}
          {hideTitles ? null : (
            <button type="button" className="v2-mind-link-button" aria-expanded={open} onClick={toggle}>
              {open ? MIND_COPY.collapse : MIND_COPY.open}
            </button>
          )}
          <button
            type="button"
            className="v2-mind-more"
            data-mind-region-menu={region.id}
            aria-label={`${MIND_COPY.regionMenu}: ${region.name}`}
            aria-expanded={regionMenu === region.id}
            onClick={() => setRegionMenu(regionMenu === region.id ? null : region.id)}
          >
            <span aria-hidden="true">{"\u22EF"}</span>
          </button>
        </header>
        {regionMenu === region.id ? (
          <RegionMenu
            region={region}
            onRename={() => {
              setRegionMenu(null);
              setRenaming(region.id);
            }}
            onChoose={(op) => {
              setRegionMenu(null);
              run(op, "menu");
            }}
          />
        ) : null}
        {hideTitles ? (
          <p className="v2-mind-empty">{MIND_COPY.privateHidden}</p>
        ) : open ? (
          renderCards(region)
        ) : null}
        {/* The corner is for a pointer only: Wider and Narrower are in the region menu. */}
        <span className="v2-mind-region-size" data-mind-region-size="" aria-hidden="true" {...handleProps(region.id, "size")} />
      </section>
    );
  };

  // What the copy that follows the pointer says: the held thing, and the verb.
  const ghostTitle =
    drag === null
      ? ""
      : drag.source.kind === "card"
        ? hidden(drag.source.id)
          ? MIND_COPY.privateCard
          : titleOf(drag.source.id)
        : faceFor(drag.source.ref).title;
  let ghostVerb: string | null = null;
  if (drag !== null && drag.target !== null) {
    const target = drag.target;
    if (target.kind === "slot" || target.kind === "later") ghostVerb = planOf(drag.source, target).label;
    else if (target.kind === "stay") ghostVerb = MIND_COPY.putBack;
    else {
      const landing = landingOf(set, drag.source, target);
      if (landing === null) ghostVerb = MIND_COPY.putBack;
      else if (landing.kind === "pile") ghostVerb = pileLabel(hidden(landing.onto) ? MIND_COPY.privateCard : titleOf(landing.onto));
      else ghostVerb = fileLabel(regionName(landing.region));
    }
  }

  const undoText =
    board.undoLabel === null
      ? MIND_COPY.nothingToUndo
      : undoLabel(room && board.undoSecret ? UNDO_PRIVATE : board.undoLabel);

  // The pane menu in the frame's header offers the same step, by the same words.
  const canUndo = board.undoLabel !== null;
  useEffect(() => {
    setUndoStep?.(canUndo ? { label: undoText, run: () => undo("menu") } : null);
    return () => setUndoStep?.(null);
  }, [setUndoStep, canUndo, undoText, undo]);

  return (
    <div
      ref={root}
      className="v2-mind"
      data-mind-pane=""
      data-room={room ? "" : undefined}
      data-focus={focus !== null ? "" : undefined}
      data-dragging={drag?.pointerType ?? regionDrag?.pointerType}
      onKeyDown={onBoardKey}
      onClick={onBoardClick}
    >
      <div className="v2-mind-bar">
        <button
          type="button"
          className="v2-mind-button"
          data-mind-undo=""
          aria-disabled={board.undoLabel === null}
          title={undoText}
          aria-label={undoText}
          onClick={() => undo("button")}
        >
          {MIND_COPY.undo}
        </button>
        {naming ? (
          <NewRegionField
            onDone={(name) => {
              setNaming(false);
              if (name === null) setFocusAfter({ kind: "undo" });
              else run({ type: "regionAdd", id: mintRegionId(set), name }, "menu");
            }}
          />
        ) : (
          <button type="button" className="v2-mind-button" onClick={() => setNaming(true)}>
            {MIND_COPY.newRegion}
          </button>
        )}
        {provided ? (
          <button
            type="button"
            className="v2-mind-button"
            data-mind-room=""
            aria-pressed={room}
            onClick={() => setRoom(!room)}
          >
            {MIND_COPY.room}
          </button>
        ) : null}
        {noticeShown !== null ? (
          <p className="v2-mind-notice" data-mind-notice="">
            <span aria-hidden="true">{noticeShown.text}</span>
            {noticeShown.plan !== undefined && day?.onUnplan !== undefined ? (
              <button
                type="button"
                className="v2-mind-link-button"
                onClick={() => {
                  const plan = noticeShown.plan;
                  if (plan === undefined) return;
                  if (day.onUnplan?.(plan.taskId)) say(PLAN_FOR_COPY.takenBack(plan.title));
                  setNotice(null);
                }}
              >
                {PLAN_FOR_COPY.takeBack}
              </button>
            ) : null}
            {noticeShown.undo === true ? (
              <button type="button" className="v2-mind-link-button" onClick={() => undo("button")}>
                {MIND_COPY.undo}
              </button>
            ) : null}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        className="v2-mind-button v2-mind-to-thought"
        onClick={() => {
          // In the press itself: a phone opens its keyboard for nothing later.
          const field = root.current?.querySelector<HTMLInputElement>("[data-mind-put-down]");
          field?.focus();
          field?.scrollIntoView?.({ block: "center" });
        }}
      >
        {MIND_COPY.toPutDown}
      </button>
      {drag !== null ? (
        <DragGhost x={drag.x} y={drag.y} title={ghostTitle} verb={ghostVerb} />
      ) : null}
      {regionDrag !== null ? (
        <DragGhost x={regionDrag.x} y={regionDrag.y} title={regionName(regionDrag.region)} verb={regionVerb()} />
      ) : null}
      {board.locked ? (
        <div className="v2-mind-locked">
          <p>{MIND_COPY.locked}</p>
          <p>
            <button
              type="button"
              className="v2-mind-link-button"
              title={MIND_COPY.startOverAsk}
              onClick={() => {
                board.startOver();
                say(MIND_COPY.startOverAsk);
              }}
            >
              {MIND_COPY.startOver}
            </button>{" "}
            {MIND_COPY.startOverAsk}
          </p>
        </div>
      ) : null}
      {board.kept > 0 ? (
        <p className="v2-mind-empty" data-mind-kept="">
          {keptNote(board.kept)}
        </p>
      ) : null}
      {board.unreadable ? <p className="v2-mind-locked">{MIND_COPY.unreadable}</p> : null}
      {board.unsaved ? (
        <p className="v2-mind-locked" data-mind-unsaved-board="">
          {MIND_COPY.unsaved}
        </p>
      ) : null}
      <SourceNote data={data} />
      <div className="v2-mind-grid">
        {regions.map(renderRegion)}
        {regionDrag !== null && regionDrag.outline !== null ? (
          <div className="v2-mind-region-outline" aria-hidden="true" style={regionDrag.outline} />
        ) : null}
      </div>
      <section className="v2-mind-tray" aria-label={MIND_COPY.tray}>
        <h3 className="v2-mind-region-name">{MIND_COPY.tray}</h3>
        {tray.length < fullTray.length ? <p className="v2-mind-empty">{MIND_COPY.trayHidden}</p> : null}
        {fullTray.length === 0 ? (
          <p className="v2-mind-empty">{MIND_COPY.trayEmpty}</p>
        ) : tray.length === 0 ? null : (
          <ul className="v2-mind-tray-list">
            {trayShown.map((ref) => {
              const key = refKey(ref);
              const face = faceFor(ref);
              return (
                <li
                  key={key}
                  className="v2-mind-card"
                  data-mind-tray-item={key}
                  data-state={face.state}
                  data-lifted={draggingId === key ? "" : undefined}
                  {...sourceProps({ kind: "tray", ref, key })}
                >
                  <h4 className="v2-mind-card-title">{face.title}</h4>
                  <button
                    type="button"
                    className="v2-mind-link-button"
                    onClick={() => setSheet({ kind: "place", ref })}
                  >
                    {MIND_COPY.placeIn}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {tray.length > TRAY_FIRST ? (
          <div className="v2-mind-tray-more">
            <input
              type="search"
              aria-label={LIVE_COPY.findInTray}
              placeholder={LIVE_COPY.findInTray}
              value={find}
              onChange={(event) => setFind(event.target.value)}
            />
            {find.trim() === "" ? (
              <button type="button" className="v2-mind-button" onClick={() => setWholeTray(!wholeTray)}>
                {wholeTray ? LIVE_COPY.showFewer : showAll(tray.length)}
              </button>
            ) : trayShown.length === 0 ? (
              <p className="v2-mind-empty">{LIVE_COPY.noneFound}</p>
            ) : null}
          </div>
        ) : null}
        {mutedShown.length > 0 ? (
          <details className="v2-mind-muted" data-mind-muted="">
            <summary>
              {MIND_COPY.muted} ({mutedShown.length})
            </summary>
            <p className="v2-mind-empty">{MIND_COPY.mutedHint}</p>
            <ul>
              {mutedShown.map(({ path, title }) => (
                <li key={path}>
                  <span>{title}</span>
                  <button
                    type="button"
                    className="v2-mind-link-button"
                    onClick={() => run({ type: "unmute", path }, "menu")}
                  >
                    {MIND_COPY.unmute}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <PutDown
          onPut={(text) => {
            const id = mintIdeaId();
            // On the board first, so the words are kept whatever the vault says.
            run({ type: "trayAdd", ref: { kind: "idea", id, text, path: null } }, "menu");
            void thoughts.write([{ id, text }]);
          }}
        />
        <ThoughtNote set={set} thoughts={thoughts} />
        {live ? (
          <BoardFile
            set={set}
            account={data.account}
            locked={board.locked}
            onOpen={(next) => board.replace(next, "opened a board file")}
            say={say}
          />
        ) : null}
      </section>
      {reading !== null && !hidden(reading.card) && !(room && !boardKnown) ? (
        <Suspense
          fallback={
            <p className="v2-mind-notice" role="status">
              {LIVE_COPY.loading}
            </p>
          }
        >
          <NoteReader
            path={reading.path}
            onClose={() => {
              setReading(null);
              setFocusAfter({ kind: "card", id: reading.card });
            }}
          />
        </Suspense>
      ) : null}
      {sheet !== null && sheet.kind === "find" ? (
        <FindSheet
          name={titleOf(sheet.card)}
          set={set}
          data={data}
          secret={(concern) => room && refIsSecret(set, data, { kind: "concern", path: concern.path })}
          guardMs={SHEET_GUARD_MS}
          onClose={closeSheet}
          onChoose={(path) => {
            setSheet(null);
            run({ type: "repoint", card: sheet.card, path }, "menu");
          }}
        />
      ) : null}
      {sheet !== null && sheet.kind !== "find" ? (
        <MindSheet
          sheet={sheet}
          set={set}
          data={shut === null ? data : { ...data, groups: data.groups.filter((group) => !shut.has(group.id)) }}
          titleOf={titleOf}
          hidden={hidden}
          onClose={closeSheet}
          onChoose={(op) => {
            // Nothing changed: back to what opened it, as Close does.
            if (run(op, "menu") === null) closeSheet();
            else setSheet(null);
          }}
        />
      ) : null}
    </div>
  );
}

/** Which edge of a card the insertion line sits on. */
type LineAt = "before" | "after";

function InsertLine({ at, axis = "y" }: { at: LineAt; axis?: FlowAxis }) {
  return <span className="v2-mind-insert" data-at={at} data-axis={axis} aria-hidden="true" />;
}

/**
 * The copy of a held card that follows the pointer, with what letting go will
 * do. It is drawn at the top of the page (a portal into the v2 root), so it
 * stays in sight over the calendar and every other pane: the card itself stays
 * where it was, dimmed, and is clipped by nothing.
 */
function DragGhost({ x, y, title, verb }: { x: number; y: number; title: string; verb: string | null }) {
  // Only drawn while a drag is live, which never happens on the server.
  if (typeof document === "undefined") return null;
  const host = document.querySelector("[data-v2-root]") ?? document.body;
  return createPortal(
    <div className="v2-mind-ghost" aria-hidden="true" style={{ left: `${x + 14}px`, top: `${y + 14}px` }}>
      <span className="v2-mind-ghost-title">{title}</span>
      {verb !== null ? <span className="v2-mind-ghost-verb">{verb}</span> : null}
    </div>,
    host,
  );
}

// ------------------------------------------------------------------ menus

type MenuChoice = "open" | "move" | "pile" | "unpile" | "mute" | "link" | "keep" | "find" | "remove";

function CardMenu({
  card,
  face,
  opens,
  tasks,
  onChoose,
}: {
  card: Card;
  face: CardFace;
  regionPrivate: boolean;
  /** The card is a note, so the reader can open it. */
  opens: boolean;
  /** The old app's page for its tasks, where they are edited. */
  tasks: string | null;
  onChoose(choice: MenuChoice): void;
}) {
  const items: Array<[MenuChoice, string]> = [
    ["move", MIND_COPY.moveTo],
    ["pile", MIND_COPY.pileWith],
  ];
  if (opens) items.unshift(["open", LIVE_COPY.openNote]);
  // The first thing to do about a note that is not where it was.
  if (face.state === "missing" && card.ref.kind === "concern") items.unshift(["find", FIND_COPY.open]);
  if (card.pile !== undefined) items.push(["unpile", MIND_COPY.unpile]);
  if (card.ref.kind === "concern") {
    if (face.linkedBy === "name") items.push(["keep", MIND_COPY.keepLink]);
    items.push(["link", face.unlinked ? MIND_COPY.linkGroup : MIND_COPY.changeLink]);
  }
  // An idea typed here lives nowhere else, so it goes back to the tray, never away.
  items.push(["mute", card.ref.kind === "concern" ? MIND_COPY.mute : MIND_COPY.toTray]);
  // A card whose thing is gone (deleted, or not at its path) can be taken off.
  if (face.state === "missing") items.push(["remove", MIND_COPY.remove]);
  return (
    <ul className="v2-mind-menu" role="menu" data-mind-nodrag="">
      {items.map(([choice, text]) => (
        <li key={choice} role="none">
          <button
            type="button"
            role="menuitem"
            onClick={(event) => {
              event.stopPropagation();
              onChoose(choice);
            }}
          >
            {text}
          </button>
        </li>
      ))}
      {tasks !== null ? (
        <li role="none">
          <a role="menuitem" href={tasks} onClick={(event) => event.stopPropagation()}>
            {LIVE_COPY.openTasks}
          </a>
        </li>
      ) : null}
    </ul>
  );
}

function RegionMenu({
  region,
  onChoose,
  onRename,
}: {
  region: Region;
  onChoose(op: MindOp): void;
  onRename(): void;
}) {
  const at = REGION_COLS.indexOf(region.cols);
  const wider = REGION_COLS[at + 1] as RegionCols | undefined;
  const narrower = REGION_COLS[at - 1] as RegionCols | undefined;
  // Wider and Narrower only mean something on the wide grid: mind.css hides
  // them where regions stack (a narrow pane, the phone).
  const items: Array<[string, MindOp | "rename", boolean]> = [
    [MIND_COPY.moveUp, { type: "regionShift", region: region.id, by: -1 }, false],
    [MIND_COPY.moveDown, { type: "regionShift", region: region.id, by: 1 }, false],
  ];
  if (wider !== undefined) items.push([MIND_COPY.wider, { type: "regionResize", region: region.id, cols: wider }, true]);
  if (narrower !== undefined)
    items.push([MIND_COPY.narrower, { type: "regionResize", region: region.id, cols: narrower }, true]);
  items.push([
    region.private ? MIND_COPY.makePublic : MIND_COPY.makePrivate,
    { type: "regionPrivate", region: region.id, private: !region.private },
    false,
  ]);
  items.push([MIND_COPY.rename, "rename", false]);
  if (region.id !== LOOSE_REGION) items.push([MIND_COPY.removeRegion, { type: "regionRemove", region: region.id }, false]);
  return (
    <ul className="v2-mind-menu" role="menu" data-mind-nodrag="">
      {items.map(([text, op, wideOnly]) => (
        <li key={text} role="none" data-mind-wide-only={wideOnly ? "" : undefined}>
          <button type="button" role="menuitem" onClick={() => (op === "rename" ? onRename() : onChoose(op))}>
            {text}
          </button>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ sheet

/**
 * The dependable path for every drag: a list of where a card can go. It
 * ignores taps for SHEET_GUARD_MS after it opens, so the tap that opened it
 * (a touch's ghost click lands where the menu item was) never chooses in it.
 */
function MindSheet({
  sheet,
  set,
  data,
  titleOf,
  hidden,
  onClose,
  onChoose,
}: {
  sheet: Exclude<Sheet, { kind: "find" }>;
  set: MindSet;
  data: MindScreenData;
  titleOf(id: string): string;
  /** Cards room view hides: never offered, so never named. */
  hidden(id: string): boolean;
  onClose(): void;
  onChoose(op: MindOp): void;
}) {
  const [armed, setArmed] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), SHEET_GUARD_MS);
    // A list with nothing to choose still needs the keyboard, for Esc.
    (first.current?.disabled === false ? first : close).current?.focus();
    return () => clearTimeout(timer);
  }, []);

  const options: Array<[string, MindOp | null]> = [];
  let title: string = MIND_COPY.moveTo;
  if (sheet.kind === "move" || sheet.kind === "place") {
    title = sheet.kind === "move" ? MIND_COPY.moveTo : MIND_COPY.placeIn;
    for (const region of regionsInOrder(set)) {
      const index = cardsIn(set, region.id).length;
      options.push([
        fileLabel(region.name),
        sheet.kind === "move"
          ? { type: "move", card: sheet.card, region: region.id, index }
          : { type: "place", ref: sheet.ref, region: region.id, index },
      ]);
    }
  } else if (sheet.kind === "pile") {
    title = MIND_COPY.pileWith;
    for (const card of readingOrder(set)) {
      if (card.id === sheet.card || hidden(card.id)) continue;
      options.push([pileLabel(titleOf(card.id)), { type: "pile", card: sheet.card, onto: card.id }]);
    }
  } else {
    title = MIND_COPY.changeLink;
    for (const group of data.groups) {
      options.push([group.name, { type: "link", path: sheet.path, group: group.id }]);
    }
    if (options.length === 0) options.push([MIND_COPY.noGroups, null]);
    else options.push([MIND_COPY.clearLink, { type: "link", path: sheet.path, group: null }]);
  }

  return (
    <div className="v2-mind-sheet" role="dialog" aria-label={title} data-mind-nodrag="" data-armed={armed ? "" : undefined}>
      <h3 className="v2-mind-region-name">{title}</h3>
      <ul>
        {options.map(([text, op], i) => (
          <li key={`${i}-${text}`}>
            <button
              ref={i === 0 ? first : undefined}
              type="button"
              className="v2-mind-sheet-option"
              disabled={op === null}
              onClick={(event) => {
                event.stopPropagation();
                if (!armed || op === null) return;
                onChoose(op);
              }}
            >
              {text}
            </button>
          </li>
        ))}
      </ul>
      <button
        ref={close}
        type="button"
        className="v2-mind-button"
        onClick={(event) => {
          event.stopPropagation();
          if (armed) onClose();
        }}
      >
        {MIND_COPY.close}
      </button>
    </div>
  );
}

// ----------------------------------------------------------------- fields

function NewRegionField({
  onDone,
  initial = "",
  label = MIND_COPY.makeRegion,
}: {
  onDone(name: string | null): void;
  initial?: string;
  label?: string;
}) {
  const [name, setName] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      className="v2-mind-field"
      onSubmit={(event) => {
        event.preventDefault();
        onDone(name.trim() === "" ? null : name.trim());
      }}
    >
      <input
        ref={input}
        aria-label={MIND_COPY.regionName}
        placeholder={MIND_COPY.regionName}
        value={name}
        maxLength={40}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onDone(null);
          }
        }}
      />
      <button type="submit" className="v2-mind-button">
        {label}
      </button>
    </form>
  );
}

function PutDown({ onPut }: { onPut(text: string): void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="v2-mind-field"
      onSubmit={(event) => {
        event.preventDefault();
        const words = text.trim();
        if (words === "") return;
        onPut(words);
        setText("");
      }}
    >
      <input
        data-mind-put-down=""
        aria-label={MIND_COPY.putDown}
        placeholder={MIND_COPY.putDownHint}
        value={text}
        maxLength={280}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" className="v2-mind-button">
        {MIND_COPY.putDown}
      </button>
    </form>
  );
}
