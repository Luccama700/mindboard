"use client";

import { useEffect, useState } from "react";

import type { PaneId } from "@/app/lib/v2/tiles";

import { useMind } from "../../_components/mind/context";

import { titleOf } from "../pane-frame";
import { HINTS, HINT_COPY, fill, type Hint } from "./copy";
import { HINT_USED_BY } from "./moves";
import { useOwnDesk, usePracticeOpen } from "./practice-store";
import { useMoves } from "./store";

/**
 * The hint to offer now: the first one not yet dismissed or used whose pane is
 * on screen. None while the three moves are running, or while their offer is
 * on screen (it waits for the Mind), so the desk says one new thing at a time.
 * A desk that does not show the Mind still gets its hints before the offer is
 * ever answered.
 */
export function hintFor(
  shown: ReadonlySet<PaneId>,
  dismissed: readonly string[],
  moves: { seen: boolean; at: number | null },
): Hint | null {
  if (moves.at !== null) return null;
  if (!moves.seen && shown.has("mind")) return null;
  return HINTS.find((hint) => shown.has(hint.pane) && !dismissed.includes(hint.id)) ?? null;
}


/**
 * One first-open hint (section 6, layer 3): one line naming its pane, with a
 * dismiss button. Never a live region, and drawn only once the browser has
 * said which hints it has seen.
 *
 * ONE PER OPENING. After Got it the desk is quiet until another pane comes on
 * screen (or the page opens again): a layout of five panes must not answer the
 * press with the next of five lines.
 */
export function FirstHint({ shown }: { shown: ReadonlySet<PaneId> }) {
  const { ready, state, dispatch } = useMoves();
  const { focus } = useMind();
  const own = useOwnDesk();
  const practicing = usePracticeOpen();
  const [quiet, setQuiet] = useState<string | null>(null);
  const focused = focus !== null && focus !== undefined;
  useEffect(() => {
    if (focused) dispatch({ type: "dismissHint", id: HINT_USED_BY.focus });
  }, [focused, dispatch]);
  if (!ready) return null;
  // On a desk of the person's own the moves run only while the practice board is open.
  const hint = hintFor(shown, state.hints, { seen: state.seen, at: own && !practicing ? null : state.at });
  const opened = [...shown].join(" ");
  if (quiet === opened && state.hints.length > 0) return null;
  if (hint === null) return null;
  const pane = titleOf(hint.pane);
  return (
    <aside className="v2-hint" aria-label={fill(HINT_COPY.label, { pane })} data-hint={hint.id}>
      <p>
        <span className="v2-hint-pane">{pane}</span> {hint.text}
      </p>
      <button type="button" onClick={() => {
          setQuiet(opened);
          dispatch({ type: "dismissHint", id: hint.id });
        }}>
        {HINT_COPY.dismiss}
      </button>
    </aside>
  );
}
