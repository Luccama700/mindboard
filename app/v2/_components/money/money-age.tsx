import { DESK_COPY } from "@/app/lib/v2/view/desk";
import { MONEY_COPY, type MoneyAge } from "@/app/lib/v2/view/money";
import { useDeskDataMaybe } from "../../_desk/desk-data-provider";
import { useMind } from "../mind/context";

// What every Money pane says about itself before it says anything else.
//
// THE AGE LINE COMES FIRST. A balance is a ledger's sum, so a ledger that
// stopped weeks ago gives a weeks old balance however recently it was read. The
// view words it once (`moneyAge`: "Last known figures." and then how old) and
// every pane draws it here, as the first element of its root, so nothing in the
// pane can be read before it. Every pane says it, because a pane can stand
// alone on a phone; so it is one quiet callout (money.css), not a box, and the
// Money layout's four panes saying it side by side do not read as four alarms.
// Plain text, never a live region.
//
// ONE SWITCH FOR THE REST. The pane's root carries `data-stale` (`staleMark`),
// and money.css quiets every `.v2-money-fig` under it: no pane has to remember
// which of its numbers to dim.

/** The sentence that says how old the pane's numbers are, or nothing when they are current. */
export function MoneyAgeLine({ age }: { age: MoneyAge }) {
  if (age.line === null) return null;
  return <p className="v2-money-age">{age.line}</p>;
}

/**
 * Why there is no forecast, when the source could not work one out, or null.
 * The panes it draws show this and never "none": a list of what is coming that
 * is empty because nobody could read it must not say that nothing is coming.
 */
export function useForecastTrouble(): string | null {
  return useDeskDataMaybe()?.trouble?.forecast ?? null;
}

/** The attribute a pane's root carries when its numbers are old. */
export function staleMark(age: MoneyAge): "" | undefined {
  return age.stale ? "" : undefined;
}

/**
 * The word beside a stale pane's main figure. A list of equals (what is
 * coming, the ledger) has no main figure and does not place it.
 */
export function LastKnown({ age }: { age: MoneyAge }) {
  if (!age.stale) return null;
  return <span className="v2-money-tag">{MONEY_COPY.lastKnownTag}</span>;
}

/**
 * The desk's one sentence for a source that holds no money data, or could not
 * read it, and for room view, which shows none.
 */
export function NoMoney() {
  const { room } = useMind();
  const trouble = useDeskDataMaybe()?.trouble?.money;
  return <p className="v2-pane-note">{room ? DESK_COPY.moneyHidden : (trouble ?? DESK_COPY.noMoney)}</p>;
}
