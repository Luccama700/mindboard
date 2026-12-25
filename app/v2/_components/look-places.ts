import { MIND_SAMPLE_KEY, loadMind } from "@/app/lib/v2/mind/store";

/** A place in the Mind, as the panel lists it. */
export interface BoardPlace {
  id: string;
  name: string;
}

const called = (...ids: string[]): readonly BoardPlace[] => ids.map((id) => ({ id, name: id }));

/** What a new board starts with, for a browser that has no board yet. */
const FIRST = called("projects", "topics", "areas", "people", "loose");
const SAMPLE_FIRST = called("making", "learning", "home", "people", "loose");

/**
 * The places to offer a colour for. The panel sits above the desk and knows
 * nothing about the board, so it looks: at the regions on the page first, then
 * (another layout is open) at the board kept under the key the desk says is its
 * own (`data-mind-key`), then at the first board's. It never guesses a key: one
 * browser can hold the sample's board and other accounts' too, and their places
 * are not this desk's. Read only, when the panel opens.
 */
export function boardPlaces(root: ParentNode | null): readonly BoardPlace[] {
  const shown = new Map<string, string>();
  for (const node of root?.querySelectorAll<HTMLElement>("[data-mind-region]") ?? []) {
    const id = node.dataset.mindRegion ?? "";
    if (id !== "" && !shown.has(id)) shown.set(id, node.getAttribute("aria-label") ?? id);
  }
  if (shown.size > 0) return Array.from(shown, ([id, name]) => ({ id, name }));

  const key = root?.querySelector<HTMLElement>("[data-mind-key]")?.dataset.mindKey;
  if (key === undefined) return FIRST;
  try {
    const kept = loadMind(window.localStorage, key);
    if (kept.kind === "board" && kept.set.regions.length > 0) {
      return kept.set.regions.map(({ id, name }) => ({ id, name }));
    }
  } catch {
    // No storage: the first board's places.
  }
  return key === MIND_SAMPLE_KEY ? SAMPLE_FIRST : FIRST;
}
