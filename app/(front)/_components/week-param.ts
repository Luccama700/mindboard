export type Search = Record<string, string | string[] | undefined>;

/**
 * The address's `week`, or null. Only a plain day is passed on; anything else
 * (a list, a sentence) is the sample's own week.
 */
export function oneWeek(search: Search): string | null {
  const week = search.week;
  return typeof week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : null;
}
