import { PALETTES_STORAGE_KEY, parsePalettes, type LookAppearance } from "@/app/lib/v2/view/look";

/** The palettes saved by name in this browser. None when storage cannot be read. */
export function readPalettes(): LookAppearance[] {
  try {
    return parsePalettes(window.localStorage.getItem(PALETTES_STORAGE_KEY));
  } catch {
    return [];
  }
}

/** False when the browser refused, so the panel can say so. */
export function writePalettes(palettes: readonly LookAppearance[]): boolean {
  try {
    window.localStorage.setItem(PALETTES_STORAGE_KEY, JSON.stringify(palettes));
    return true;
  } catch {
    return false;
  }
}
