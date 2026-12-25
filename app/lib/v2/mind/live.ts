// The Mind's data from the account's own things: which vault notes are
// concerns, what is read out of a note, how task rows become groups, and the
// first board they are laid out on.
//
// PURE. Paths, texts and rows come in; `MindScreenData` parts go out. The
// reading is done by app/lib/v2/live/mind.ts, and nothing here has a clock.
//
// WHAT IS TAKEN OUT OF A NOTE, AND NOTHING ELSE: whether it is a hub, the day
// it was last touched (frontmatter `updated`, or `created`), and the first
// line under a `## Now` heading. The rest of a note never reaches the desk
// until the person opens it. A person's note gives its name and day only.
//
// PEOPLE IS THE TOP LEVEL People FOLDER, ALWAYS. The People page's own sync
// matches only that folder, so the role map must never point it elsewhere.

import { zonedDateKey, zonedIso, zonedWallTimeToUtcMs } from "@/app/lib/snapshots/zoned-time";
import { parseFrontmatter } from "@/app/lib/brain/parse";

import { compareConcerns, reconcile } from "./arrange";
import { groupOf, linkedGroups, suggestLinks } from "./links";
import { LOOSE, MAX_PATH, MAX_TEXT, MIND_CARD_CAP, MIND_VERSION, cardIdFor, refKey, settle } from "./parse";
import type {
  Card,
  CardRef,
  MindConcern,
  MindGroup,
  MindIdea,
  MindScreenData,
  MindSet,
  NextStep,
  Region,
  VaultRole,
  WrittenIdea,
} from "./types";
import type { DateKey, Instant } from "../types";

/** The one place a role is tied to a folder of the vault. */
export const VAULT_LAYOUT: Readonly<Record<VaultRole, string>> = {
  people: "People",
  projects: "Projects",
  areas: "Areas",
  topics: "Topics",
};

/** The order notes are read in, when there is not time to read them all. */
export const ROLE_ORDER: readonly VaultRole[] = ["projects", "areas", "topics", "people"];

// ---------------------------------------------------------------- concerns

export interface ConcernPath {
  path: string;
  title: string;
  role: VaultRole;
}

function fileName(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/i, "");
}

/**
 * The notes that are concerns, from the vault's paths alone. A role folder's
 * own hub (Projects/Projects.md) is not one. A note deeper down is (an area
 * may keep sub folders), except under People, which is flat.
 */
export function concernPaths(paths: readonly string[]): ConcernPath[] {
  const out: ConcernPath[] = [];
  for (const path of paths) {
    const parts = path.split("/");
    if (parts.length < 2 || path.length > MAX_PATH || !/\.md$/i.test(path)) continue;
    const role = ROLE_ORDER.find((each) => VAULT_LAYOUT[each] === parts[0]);
    if (role === undefined) continue;
    if (role === "people" && parts.length !== 2) continue;
    const title = fileName(path);
    if (title === "" || (parts.length === 2 && title.toLowerCase() === parts[0].toLowerCase())) continue;
    out.push({ path, title, role });
  }
  return out;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/** A real calendar day at the start of a frontmatter value, or null. */
function dayIn(value: string | undefined): DateKey | null {
  const match = DAY.exec(value?.trim() ?? "");
  if (match === null) return null;
  const [, year, month, day] = match.map(Number);
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? match[0] : null;
}

/** The start of a day in the zone, as an instant with the zone's offset. */
export function startOfDay(day: DateKey, timeZone: string): Instant {
  return zonedIso(zonedWallTimeToUtcMs(day, 0, 0, timeZone), timeZone);
}

/** Links, emphasis and list marks taken off one line of a note. */
function plainLine(line: string): string {
  return line
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
    .replace(/!?\[\[([^[\]|]+)(?:\|([^[\]]*))?\]\]/g, (_all, target: string, alias?: string) => alias?.trim() || target)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`|~~)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const NOW_HEADING = /^##\s+now\b(.*)$/i;
const MAX_STEP = 200;

/** The first line under `## Now`, with the date in the heading or the line. */
export function nextStepIn(body: string): NextStep | null {
  let heading: string | null = null;
  let fence = false;
  for (const raw of body.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    if (heading === null) {
      const match = NOW_HEADING.exec(line);
      if (match !== null) heading = match[1];
      continue;
    }
    if (/^#{1,6}\s/.test(line)) return null;
    const text = plainLine(line);
    if (text === "") continue;
    const on = /\d{4}-\d{2}-\d{2}/.exec(heading) ?? /\d{4}-\d{2}-\d{2}/.exec(text);
    return { text: text.slice(0, MAX_STEP), on: on === null ? null : dayIn(on[0]) };
  }
  return null;
}

/** What one note says about itself, or null for a hub, which is no concern. */
export function concernFrom(
  at: ConcernPath,
  markdown: string | null,
  now: Instant,
  timeZone: string,
): MindConcern | null {
  const base = { path: at.path, title: at.title, role: at.role };
  if (markdown === null) return { ...base, touchedAt: null, nextStep: null };
  const { frontmatter, body } = parseFrontmatter(markdown);
  if (frontmatter.type?.trim().toLowerCase() === "hub") return null;
  const today = zonedDateKey(Date.parse(now), timeZone);
  const day = dayIn(frontmatter.updated) ?? dayIn(frontmatter.created);
  return {
    ...base,
    // A day ahead of today is a slip of the pen, not a visit from the future.
    touchedAt: day === null ? null : startOfDay(day > today ? today : day, timeZone),
    nextStep: at.role === "people" ? null : nextStepIn(body),
  };
}

// ------------------------------------------------------------------- ideas

/** Where a thought put down on the board came from, as its note says. */
export const IDEA_SOURCE = "board";
const IDEA_MARK = "Thought - ";
/** What `capture_to_brain` names its notes: day, clock, title, and " -2" on a clash. */
const IDEA_PATH = /^Inbox\/(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2}) Thought - (.+?)(?: -\d+)?\.md$/;
const MAX_IDEA_TITLE = 60;

/** The title a thought's note is given: a mark the board can find it by, then its first words. */
export function ideaTitle(text: string): string {
  // The capture drops these from a file name too; done first, so a thought of
  // nothing but dots still gets a name.
  const line = text.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  // Counted as the capture counts (an emoji is two), and never cut inside one.
  let cut = "";
  for (const letter of line) {
    if (cut.length + letter.length > MAX_IDEA_TITLE) break;
    cut += letter;
  }
  const words = (cut.length < line.length ? cut.replace(/\s+\S*$/, "") : cut).replace(/[.\s]+$/, "");
  return `${IDEA_MARK}${words === "" ? "untitled" : words}`;
}

/** The notes the board itself wrote, still in the Inbox, newest first. */
export function ideaPaths(paths: readonly string[]): string[] {
  return paths.filter((path) => IDEA_PATH.test(path)).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

/**
 * One of them, from its path and its text when that was read. Null when it is
 * somebody else's note. The clock in the name is the account's own
 * (app/lib/mcp/brain.ts), whatever zone the desk is read in.
 */
export function ideaFrom(
  path: string,
  markdown: string | null,
  timeZone: string,
  accountZone: string = timeZone,
): MindIdea | null {
  const match = IDEA_PATH.exec(path);
  if (match === null) return null;
  const [, day, hour, minute, words] = match;
  const capturedAt = zonedIso(zonedWallTimeToUtcMs(day, Number(hour), Number(minute), accountZone), timeZone);
  if (markdown === null) return { path, text: words, capturedAt };
  const { frontmatter, body } = parseFrontmatter(markdown);
  if (frontmatter.source !== IDEA_SOURCE) return null;
  return { path, text: body.trim().slice(0, MAX_TEXT) || words, capturedAt };
}

// ------------------------------------------------------------------ groups

/** A row of `groups`, as the desk selects it. */
export interface LiveGroupRow {
  id: string;
  name: string | null;
  color: string | null;
  archived: boolean | null;
  google_calendar_id: string | null;
}

/** An open task, as much of its row as a group's card needs. */
export interface LiveTaskRow {
  id: string;
  title: string | null;
  group_id: string | null;
  due_date: string | null;
  due_time: string | null;
  status: string;
}

const NO_COLOR = "#8a8a8a";
const COLOR = /^#[0-9a-f]{3,8}$/i;

/** Started first, then by when it is due (undated last), then by title. */
function compareTasks(a: LiveTaskRow, b: LiveTaskRow): number {
  const started = Number(b.status === "doing") - Number(a.status === "doing");
  if (started !== 0) return started;
  const key = (row: LiveTaskRow) => `${row.due_date ?? "9999-99-99"} ${row.due_time ?? "99:99"}`;
  const ka = key(a);
  const kb = key(b);
  if (ka !== kb) return ka < kb ? -1 : 1;
  const ta = a.title ?? "";
  const tb = b.title ?? "";
  return ta < tb ? -1 : ta > tb ? 1 : a.id < b.id ? -1 : 1;
}

/** The groups in use, those with something open first, each with its open count and next task. */
export function mindGroups(groups: readonly LiveGroupRow[], tasks: readonly LiveTaskRow[]): MindGroup[] {
  const open = new Map<string, LiveTaskRow[]>();
  for (const task of tasks) {
    if (task.group_id === null || (task.status !== "todo" && task.status !== "doing")) continue;
    const list = open.get(task.group_id);
    if (list === undefined) open.set(task.group_id, [task]);
    else list.push(task);
  }
  return groups
    .filter((group) => group.archived !== true)
    .map((group): MindGroup => {
      const list = (open.get(group.id) ?? []).sort(compareTasks);
      const next = list[0];
      return {
        id: group.id,
        name: group.name?.trim() || "Untitled group",
        color: group.color !== null && COLOR.test(group.color) ? group.color : NO_COLOR,
        openCount: list.length,
        nextTask: next === undefined ? null : next.title?.trim() || "Untitled task",
        nextTaskId: next?.id ?? null,
        calendarId: group.google_calendar_id || null,
      };
    })
    .sort((a, b) => Number(b.openCount > 0) - Number(a.openCount > 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// ------------------------------------------------------------- first board

/**
 * How many cards each region starts with. A vault of several hundred notes
 * would otherwise open as a wall of them. The newest touched get the places and
 * the rest wait in the tray. People is closed, so it can hold more.
 */
export const FIRST_CARDS: Readonly<Record<VaultRole, number>> = { projects: 12, areas: 8, topics: 6, people: 60 };
const FIRST_GROUPS = 12;

const FIRST_REGIONS: readonly Region[] = [
  { id: "projects", name: "projects", role: "projects", private: false, col: 1, row: 1, cols: 8, collapsed: false },
  { id: "topics", name: "topics", role: "topics", private: false, col: 9, row: 1, cols: 4, collapsed: false },
  { id: "areas", name: "areas", role: "areas", private: false, col: 1, row: 2, cols: 8, collapsed: false },
  { id: "people", name: "people", role: "people", private: true, col: 9, row: 2, cols: 4, collapsed: true },
  { id: LOOSE, name: "loose", private: false, col: 1, row: 3, cols: 12, collapsed: false },
];

const auto = (ref: CardRef, region: string, index: number): Card => ({
  id: cardIdFor(ref),
  ref,
  region,
  index,
  size: 1,
  placedBy: "auto",
});

/** The board an account starts from: every card `auto`, and whatever does not fit in the tray. */
export function liveFirstBoard(data: Pick<MindScreenData, "concerns" | "groups" | "ideas">): MindSet {
  const empty: MindSet = {
    version: MIND_VERSION,
    regions: FIRST_REGIONS.map((region) => ({ ...region })),
    cards: [],
    tray: [],
    links: {},
    muted: [],
  };
  const linked = suggestLinks(empty, data.concerns, data.groups);
  const sorted = [...data.concerns].sort(compareConcerns);
  const cards: Card[] = [];
  const shown = new Set<string>();
  for (const role of ROLE_ORDER) {
    const all = sorted.filter((concern) => concern.role === role);
    // One with tasks behind it comes before one without, whatever its date.
    const first = [
      ...all.filter((concern) => groupOf(linked, concern.path) !== null),
      ...all.filter((concern) => groupOf(linked, concern.path) === null),
    ]
      .slice(0, FIRST_CARDS[role])
      .sort(compareConcerns);
    first.forEach((concern, index) => {
      cards.push(auto({ kind: "concern", path: concern.path }, role, index));
      const group = groupOf(linked, concern.path);
      if (group !== null) shown.add(group);
    });
  }
  data.groups
    .filter((group) => group.openCount > 0 && !shown.has(group.id))
    .slice(0, FIRST_GROUPS)
    .forEach((group, index) => cards.push(auto({ kind: "group", id: group.id }, LOOSE, index)));
  const whole: MindScreenData = { vaultReadAt: null, initial: null, ...data };
  return reconcile(settle({ ...linked, cards }), whole);
}

// ------------------------------------------------- a saved board, brought up

/**
 * A concern whose note is at another path now, under the same file name, is
 * the same concern: its card, its link and its mute follow it. Only when there
 * is exactly one such note and nothing on the board points at it already.
 */
export function followMoves(set: MindSet, data: MindScreenData): MindSet {
  if (data.vaultReadAt === null) return set;
  const here = new Set(data.concerns.map((concern) => concern.path));
  const held = new Set<string>([...Object.keys(set.links), ...set.muted]);
  for (const card of set.cards) if (card.ref.kind === "concern") held.add(card.ref.path);
  const waiting = new Set<string>();
  for (const ref of set.tray) if (ref.kind === "concern") waiting.add(ref.path);

  const byName = (paths: Iterable<string>) => {
    const out = new Map<string, string[]>();
    for (const path of paths) {
      const name = fileName(path).toLowerCase();
      out.set(name, [...(out.get(name) ?? []), path]);
    }
    return out;
  };
  const gone = byName([...new Set([...held, ...waiting])].filter((path) => !here.has(path)));
  if (gone.size === 0) return set;
  const free = byName([...here].filter((path) => !held.has(path)));
  const moved = new Map<string, string>();
  for (const [name, from] of gone) {
    const to = free.get(name);
    if (from.length === 1 && to?.length === 1) moved.set(from[0], to[0]);
  }
  if (moved.size === 0) return set;

  const arrived = new Set(moved.values());
  const follow = (ref: CardRef): CardRef => {
    const to = ref.kind === "concern" ? moved.get(ref.path) : undefined;
    return to === undefined ? ref : { kind: "concern", path: to };
  };
  const ids = new Map([...moved].map(([from, to]) => [
    cardIdFor({ kind: "concern", path: from }),
    cardIdFor({ kind: "concern", path: to }),
  ]));
  return settle({
    ...set,
    cards: set.cards.map((card) => {
      const next: Card = { ...card, id: ids.get(card.id) ?? card.id, ref: follow(card.ref) };
      if (card.pile !== undefined) next.pile = ids.get(card.pile) ?? card.pile;
      return next;
    }),
    tray: set.tray.filter((ref) => !(ref.kind === "concern" && arrived.has(ref.path))).map(follow),
    links: Object.fromEntries(Object.entries(set.links).map(([path, group]) => [moved.get(path) ?? path, group])),
    muted: set.muted.map((path) => moved.get(path) ?? path),
  });
}

/** The groups that a note which is there now shows on its card. */
function shownByNotes(set: MindSet, data: MindScreenData): Set<string> {
  const here = new Set(data.concerns.map((concern) => concern.path));
  const links = Object.fromEntries(Object.entries(set.links).filter(([path]) => here.has(path)));
  return linkedGroups({ ...set, links });
}

/**
 * Nothing waits in the tray for a thing that is gone: a note that was deleted
 * or filed elsewhere, a group that was archived, or one its note shows. Cards
 * the person can see on the board stay and say so, and words kept only here are
 * never dropped.
 */
function sweepTray(set: MindSet, data: MindScreenData): MindSet {
  const concerns = new Set(data.concerns.map((concern) => concern.path));
  const groups = new Set(data.groups.map((group) => group.id));
  const ideas = new Set(data.ideas.map((idea) => idea.path));
  const shown = shownByNotes(set, data);
  const tray = set.tray.filter((ref) => {
    if (ref.kind === "group") return !shown.has(ref.id) && (data.groupsUnread === true || groups.has(ref.id));
    if (data.vaultReadAt === null) return true;
    if (ref.kind === "concern") return concerns.has(ref.path);
    if (ref.kind === "idea") return ref.path === null || ideas.has(ref.path);
    return true;
  });
  return tray.length === set.tray.length ? set : { ...set, tray };
}

/**
 * A group linked to a note that was deleted, or renamed past recognition, has
 * no card to be seen on: it waits in the tray, so its tasks never leave the
 * board. The link itself is kept, for when the person finds the note again.
 */
function freeGroups(set: MindSet, data: MindScreenData): MindSet {
  if (data.vaultReadAt === null) return set;
  const shown = shownByNotes(set, data);
  const hidden = linkedGroups(set);
  const here = new Set([...set.cards.map((card) => card.ref), ...set.tray].map(refKey));
  const freed = data.groups
    .filter((group) => hidden.has(group.id) && !shown.has(group.id))
    .map((group): CardRef => ({ kind: "group", id: group.id }))
    .filter((ref) => !here.has(refKey(ref)));
  return freed.length === 0 ? set : { ...set, tray: [...set.tray, ...freed] };
}

/**
 * A board first saved while the notes could not be read has never held one.
 * When they can be, they are laid out in its regions as on a first board,
 * instead of all landing in the tray. A group one of them shows gives up the
 * card it was given meanwhile, unless the person has placed it or piled on it.
 */
function adoptConcerns(set: MindSet, data: MindScreenData): MindSet {
  if (data.initial === null || data.concerns.length === 0) return set;
  if (set.muted.length > 0 || Object.keys(set.links).length > 0) return set;
  const isConcern = (ref: CardRef) => ref.kind === "concern";
  if (set.tray.some(isConcern) || set.cards.some((card) => isConcern(card.ref))) return set;
  const placed: Card[] = [];
  const taken = new Set(set.cards.map((card) => card.id));
  for (const card of data.initial.cards) {
    if (!isConcern(card.ref) || taken.has(card.id) || set.cards.length + placed.length >= MIND_CARD_CAP) continue;
    const role = data.initial.regions.find((region) => region.id === card.region)?.role;
    const region = set.regions.find((each) => each.role !== undefined && each.role === role);
    if (region === undefined) continue;
    placed.push({ ...card, region: region.id, index: 1_000 + card.index });
  }
  // Only for a note that got a card here: one left in the tray shows no tasks.
  const { initial } = data;
  const shown = new Set(placed.map((card) => (card.ref.kind === "concern" ? groupOf(initial, card.ref.path) : null)));
  const piledOn = new Set(set.cards.map((card) => card.pile));
  const cards = set.cards.filter(
    (card) =>
      card.ref.kind !== "group" || card.placedBy === "user" || piledOn.has(card.id) || !shown.has(card.ref.id),
  );
  const tray = set.tray.filter((ref) => ref.kind !== "group" || !shown.has(ref.id));
  return settle({ ...set, cards: [...cards, ...placed], tray });
}

/**
 * Words that are only on this board, when the vault has them already: the
 * answer to a save was lost, or the board came from a file older than the save.
 * The card is that note, so it is not offered twice or saved a second time.
 */
function knowSaved(set: MindSet, data: MindScreenData): MindSet {
  const refs = [...set.tray, ...set.cards.map((card) => card.ref)].filter((ref) => ref.kind === "idea");
  const own = refs.filter((ref) => ref.path === null);
  if (own.length === 0) return set;
  const held = new Set(refs.map((ref) => ref.path));
  const free = data.ideas.filter((idea) => !held.has(idea.path));
  const found = own.flatMap((ref): WrittenIdea[] => {
    const at = free.findIndex((idea) => idea.text.trim() === ref.text.trim());
    if (at < 0) return [];
    const [idea] = free.splice(at, 1);
    return [{ id: ref.id, path: idea.path, text: idea.text, at: idea.capturedAt }];
  });
  return withWritten(set, found);
}

/** A saved board against what the account's things are now. Moves no card, and is safe to run again. */
export function bringUpToDate(set: MindSet, data: MindScreenData): MindSet {
  const pointed = knowSaved(withWritten(set, data.written ?? []), data);
  return adoptConcerns(freeGroups(sweepTray(followMoves(pointed, data), data), data), data);
}

/**
 * The board to draw from a saved one: `reconcile`, and on the live source
 * everything above first. The sample's things never change, so its board is
 * read as it always was.
 */
export function refreshed(set: MindSet, data: MindScreenData): MindSet {
  return reconcile(data.account === undefined ? set : bringUpToDate(set, data), data);
}

// --------------------------------------------------- thoughts written down

/** The board with each written thought pointing at its note. */
export function withWritten(set: MindSet, written: readonly WrittenIdea[]): MindSet {
  if (written.length === 0) return set;
  const paths = new Map(written.map((idea) => [idea.id, idea.path]));
  let changed = false;
  const point = (ref: CardRef): CardRef => {
    const path = ref.kind === "idea" && ref.path === null ? paths.get(ref.id) : undefined;
    if (path === undefined || ref.kind !== "idea") return ref;
    changed = true;
    return { ...ref, path };
  };
  const cards = set.cards.map((card) => ({ ...card, ref: point(card.ref) }));
  const tray = set.tray.map(point);
  return changed ? { ...set, cards, tray } : set;
}

/** How far behind a write GitHub's list of files may still be. */
const LIST_LAG_MS = 120_000;

/**
 * Words that are only on this board, carried to one that takes its place (a
 * board opened from a file): Undo forgets after a while, and nothing else has them.
 */
export function carryThoughts(from: MindSet, to: MindSet): MindSet {
  const own = [...from.tray, ...from.cards.map((card) => card.ref)].filter(
    (ref) => ref.kind === "idea" && ref.path === null,
  );
  // settle leaves out the ones the other board has already.
  return own.length === 0 ? to : settle({ ...to, tray: [...to.tray, ...own] });
}

/** The source's data with what this browser wrote, and the thoughts its list of notes may not have yet. */
export function withFreshIdeas(data: MindScreenData, written: readonly WrittenIdea[]): MindScreenData {
  if (written.length === 0) return data;
  const known = new Set(data.ideas.map((idea) => idea.path));
  const readAt = data.vaultReadAt === null ? Number.NEGATIVE_INFINITY : Date.parse(data.vaultReadAt);
  const fresh = written
    .filter((idea) => !known.has(idea.path) && Date.parse(idea.at) >= readAt - LIST_LAG_MS)
    .map((idea): MindIdea => ({ path: idea.path, text: idea.text, capturedAt: idea.at }));
  return { ...data, written, ideas: fresh.length === 0 ? data.ideas : [...data.ideas, ...fresh] };
}
