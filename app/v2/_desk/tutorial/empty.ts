// What an empty region of the Mind says (PLAN.md section 6, layer 4): where its
// cards come from, and the one thing to do. Pure.

import type { MindScreenData, Region, VaultRole } from "@/app/lib/v2/mind/types";

import { EMPTY_COPY, fill } from "./copy";

const FOLDER: Record<VaultRole, string> = {
  people: "People",
  projects: "Projects",
  areas: "Areas",
  topics: "Topics",
};

/**
 * A region that gathers a folder and has never had anything to gather says so.
 * One that is only empty because its cards were put elsewhere (or that the
 * person made) says how to fill it.
 */
export function regionEmptyLine(region: Region, data: MindScreenData): string {
  if (region.role === undefined || data.concerns.some((concern) => concern.role === region.role)) return EMPTY_COPY.region;
  return fill(data.vaultReadAt === null ? EMPTY_COPY.unread : EMPTY_COPY.folder, { folder: FOLDER[region.role] });
}
