// Everything about the desk's look that is more than a page and an accent: the
// colour of each place in the Mind, the colour of "now", the glow, the text
// size, the spacing, a name, and the ready made palettes that set them together.
//
// BUILT ON appearance.ts, NOT BESIDE IT. The page and the accent stay where they
// were (`schemeId`, `background`, `accent`), under the same storage key, so a
// choice saved before this module still reads. The rest hangs off one optional
// `look`. A browser that chose nothing has no look, gets no extra token, and
// paints exactly what the stylesheet's defaults paint.
//
// THE GUARD IS THE SAME ONE. A place's colour and the now colour are colours the
// owner picked, exactly like a group's, so they go through identityTokens: the
// mark clears 3:1, the same colour as text clears 4.5:1, and what he picked is
// kept as he picked it. The Mind also tints whole cards with these hues, so the
// share of the tint is worked out too (`--v2-tint`), and shrinks only on the
// schemes where the full tint would push the text under the bar.
//
// Pure. No DOM, no storage, no clock.

import {
  CUSTOM_SCHEME_ID,
  DEFAULT_APPEARANCE,
  SCHEMES,
  contrast,
  identityTokens,
  isDarkBackground,
  mixHex,
  normalizeHex,
  parseAppearance,
  resolveAppearance,
  schemeById,
  tokensFor,
  type Appearance,
} from "./appearance";

export const GLOWS = ["off", "soft", "full"] as const;
export const TEXT_SIZES = ["normal", "large", "larger"] as const;
export const DENSITIES = ["compact", "normal", "roomy"] as const;

export type Glow = (typeof GLOWS)[number];
export type TextSize = (typeof TEXT_SIZES)[number];
export type Density = (typeof DENSITIES)[number];

/** What a choice carries besides its page and accent. Only what was chosen is kept. */
export interface Look {
  /** The ready made palette a custom pair started from: it fills in what is not chosen. */
  preset?: string;
  /** The colour of now. */
  now?: string;
  /** Colours of places, by placeKey, and "*0" to "*3" for places nobody has coloured. */
  places?: Record<string, string>;
  glow?: Glow;
  text?: TextSize;
  density?: Density;
  /** What the owner calls it. */
  name?: string;
}

export interface LookAppearance extends Appearance {
  look?: Look;
}

/** Every string the panel prints that appearance.ts did not already have. */
export const LOOK_COPY = {
  preview: "Preview",
  undo: "Put back",
  now: "Now",
  one: "From one colour",
  oneHint: "Pick one. The rest is made to fit it.",
  oneColour: "One colour",
  dark: "Dark",
  light: "Light",
  places: "Places in the Mind",
  placesNone: "Same as the accent",
  glow: "Glow",
  text: "Text size",
  density: "Spacing",
  guard: "Text adjusts by itself so it stays readable.",
  saved: "Saved palettes",
  name: "Name",
  save: "Save these colours",
  noName: "Type a name for them first.",
  remove: "Remove",
  full: "Twelve is the most this browser keeps. Remove one first.",
  notSaved: "This browser would not save it. The colours stay until you close the page.",
} as const;

export const GLOW_NAMES: Record<Glow, string> = { off: "Off", soft: "Soft", full: "Full" };
export const TEXT_NAMES: Record<TextSize, string> = {
  normal: "Normal",
  large: "Large",
  larger: "Larger",
};
export const DENSITY_NAMES: Record<Density, string> = {
  compact: "Compact",
  normal: "Comfortable",
  roomy: "Roomy",
};

// ------------------------------------------------------------------ places

/** How many colours are shared out among places that have none of their own. */
export const SPARE_PLACES = 4;

const MAX_PLACES = 40;
const MAX_NAME = 40;

function hash(text: string): number {
  let out = 5381;
  for (let i = 0; i < text.length; i += 1) out = ((out * 33) ^ text.charCodeAt(i)) >>> 0;
  return out;
}

/**
 * A region's id as part of a custom property's name. An id is whatever the board
 * holds, so anything but a short plain word is replaced by its hash. Renaming a
 * region keeps its id, and so its colour.
 */
export function placeKey(id: string): string {
  return /^[A-Za-z0-9_-]{1,40}$/.test(id) ? id : `x${hash(id).toString(36)}`;
}

function spareOf(id: string): number {
  return hash(id) % SPARE_PLACES;
}

/**
 * What a region sets on itself. It names tokens and never a colour, so the
 * server's markup is right for every palette. When the palette has no colour for
 * this place both names are empty, and colors.css falls back to what the Mind
 * drew before places had colours.
 */
export function placeStyle(id: string): Record<"--mind-place" | "--mind-place-ink", string> {
  const key = placeKey(id);
  const spare = spareOf(id);
  return {
    "--mind-place": `var(--v2-place-${key}, var(--v2-spare-${spare}))`,
    "--mind-place-ink": `var(--v2-ink-of-${key}, var(--v2-spare-${spare}-ink))`,
  };
}

/** The colour a place has in this look, or null when it has none of its own. */
export function placeColour(look: ResolvedLook, id: string): string | null {
  const own = (key: string) => (Object.hasOwn(look.places, key) ? look.places[key] : null);
  return own(placeKey(id)) ?? own(`*${spareOf(id)}`);
}

/** The places a new board has. The two vocabularies are the real board's and the sample's. */
function places(
  making: string,
  learning: string,
  home: string,
  people: string,
  loose: string,
  spare: readonly [string, string, string, string],
): Record<string, string> {
  return {
    projects: making,
    making,
    topics: learning,
    learning,
    areas: home,
    home,
    people,
    loose,
    "*0": spare[0],
    "*1": spare[1],
    "*2": spare[2],
    "*3": spare[3],
  };
}

// ----------------------------------------------------------------- presets

export interface Preset {
  id: string;
  name: string;
  background: string;
  accent: string;
  now: string | null;
  places: Record<string, string>;
  glow: Glow;
}

function fromScheme(id: string, more: Partial<Preset> = {}): Preset {
  const scheme = schemeById(id) ?? SCHEMES[0];
  return { ...scheme, now: null, places: {}, glow: "off", ...more };
}

/** The ready made palettes, in the order the panel offers them. */
export const PRESETS: readonly Preset[] = [
  {
    id: "night-sky",
    name: "Night sky",
    background: "#000000",
    accent: "#A78BFA",
    now: "#FFC27A",
    places: places("#B69CFF", "#809CFF", "#F09CDE", "#FFA8A8", "#C8BEE8", [
      "#80D6CC",
      "#9CC8FF",
      "#D7E08A",
      "#E8B8A0",
    ]),
    glow: "soft",
  },
  // Plain on purpose: one accent, no hue per place, no glow.
  fromScheme("black-purple"),
  fromScheme("paper-ink", {
    now: "#B4470F",
    places: places("#4338CA", "#1D5FA8", "#9A2C6E", "#A63A2B", "#6B6256", [
      "#1F6F5C",
      "#7A5A12",
      "#5B3F9E",
      "#3F6B22",
    ]),
  }),
  {
    id: "daylight",
    name: "Daylight",
    background: "#FFFFFF",
    accent: "#7C3AED",
    now: "#C2410C",
    places: places("#7C3AED", "#2563EB", "#C026D3", "#DC2626", "#64748B", [
      "#0F766E",
      "#0369A1",
      "#4D7C0F",
      "#B45309",
    ]),
    glow: "off",
  },
  fromScheme("night-indigo", { now: "#FFC27A" }),
  fromScheme("graphite-teal", { now: "#FFC27A" }),
];

export function presetById(id: string | undefined): Preset | null {
  return PRESETS.find((preset) => preset.id === id) ?? null;
}

/** The palette a choice rests on, for whatever it does not say itself. */
function baseOf(appearance: LookAppearance): Preset | null {
  return presetById(
    appearance.schemeId === CUSTOM_SCHEME_ID ? appearance.look?.preset : appearance.schemeId,
  );
}

export interface ResolvedLook {
  background: string;
  accent: string;
  /** Null when now has no colour of its own and takes the accent. */
  now: string | null;
  places: Record<string, string>;
  glow: Glow;
  text: TextSize;
  density: Density;
}

export function resolveLook(appearance: LookAppearance): ResolvedLook {
  const base = baseOf(appearance);
  const look = appearance.look ?? {};
  return {
    ...resolveAppearance(appearance),
    now: look.now ?? base?.now ?? null,
    places: { ...base?.places, ...look.places },
    glow: look.glow ?? base?.glow ?? "off",
    text: look.text ?? "normal",
    density: look.density ?? "normal",
  };
}

/** `look` with nothing empty in it, or undefined when nothing is left. */
function tidy(look: Look): Look | undefined {
  const out: Look = {};
  if (look.preset !== undefined) out.preset = look.preset;
  if (look.now !== undefined) out.now = look.now;
  if (look.places !== undefined && Object.keys(look.places).length > 0) out.places = look.places;
  if (look.glow !== undefined) out.glow = look.glow;
  if (look.text !== undefined && look.text !== "normal") out.text = look.text;
  if (look.density !== undefined && look.density !== "normal") out.density = look.density;
  if (look.name !== undefined && look.name !== "") out.name = look.name;
  return Object.keys(out).length === 0 ? undefined : out;
}

function withLook(appearance: Appearance, look: Look): LookAppearance {
  const { schemeId, background, accent } = appearance;
  const kept = tidy(look);
  return kept === undefined
    ? { schemeId, background, accent }
    : { schemeId, background, accent, look: kept };
}

/** The text size and spacing are about eyes, not colours: a new palette keeps them. */
function sizesOf(appearance: LookAppearance): Look {
  return { text: appearance.look?.text, density: appearance.look?.density };
}

/** A ready made palette, whole. Its own glow comes with it. */
export function choosePreset(current: LookAppearance, preset: Preset): LookAppearance {
  if (schemeById(preset.id) !== null) {
    return withLook(
      { schemeId: preset.id, background: null, accent: null },
      sizesOf(current),
    );
  }
  return withLook(
    { schemeId: CUSTOM_SCHEME_ID, background: preset.background, accent: preset.accent },
    { ...sizesOf(current), preset: preset.id },
  );
}

/** The ready made palette on screen, or null once any of its colours was changed. */
export function activePreset(appearance: LookAppearance): Preset | null {
  const base = baseOf(appearance);
  if (base === null) return null;
  const { background, accent } = resolveAppearance(appearance);
  const look = appearance.look;
  const own =
    look?.now !== undefined || look?.places !== undefined || look?.glow !== undefined;
  return !own && background === base.background && accent === base.accent ? base : null;
}

/**
 * One of the two main colours. Touching either makes the pair the owner's own,
 * seeded from what is on screen: a new page while Paper is on keeps Paper's
 * accent, its places and its now.
 */
export function pickMain(
  current: LookAppearance,
  part: "background" | "accent",
  value: string,
): LookAppearance {
  const colour = normalizeHex(value);
  if (colour === null) return current;
  const { background, accent } = resolveAppearance(current);
  return withLook(
    {
      schemeId: CUSTOM_SCHEME_ID,
      background: part === "background" ? colour : background,
      accent: part === "accent" ? colour : accent,
    },
    { ...current.look, preset: baseOf(current)?.id, name: undefined },
  );
}

export function pickNow(current: LookAppearance, value: string): LookAppearance {
  const colour = normalizeHex(value);
  if (colour === null) return current;
  return withLook(current, { ...current.look, now: colour, name: undefined });
}

export function pickPlace(current: LookAppearance, id: string, value: string): LookAppearance {
  const colour = normalizeHex(value);
  if (colour === null) return current;
  return withLook(current, {
    ...current.look,
    places: { ...current.look?.places, [placeKey(id)]: colour },
    name: undefined,
  });
}

export function pickGlow(current: LookAppearance, glow: Glow): LookAppearance {
  return withLook(current, { ...current.look, glow });
}

export function pickText(current: LookAppearance, text: TextSize): LookAppearance {
  return withLook(current, { ...current.look, text });
}

export function pickDensity(current: LookAppearance, density: Density): LookAppearance {
  return withLook(current, { ...current.look, density });
}

/** The same colours, called something. */
export function named(current: LookAppearance, name: string): LookAppearance {
  return withLook(current, { ...current.look, name: name.trim().slice(0, MAX_NAME) });
}

/** A saved palette, put on: its colours and glow, with the sizes that are on now. */
export function wear(current: LookAppearance, saved: LookAppearance): LookAppearance {
  return withLook(saved, { ...saved.look, ...sizesOf(current) });
}

export function sameLook(a: LookAppearance, b: LookAppearance): boolean {
  return JSON.stringify(withLook(a, a.look ?? {})) === JSON.stringify(withLook(b, b.look ?? {}));
}

// --------------------------------------------------- a palette from one colour

function toHsl(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function fromHsl(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
}

const AMBER = 35;

/**
 * A whole palette from one colour. The colour is the accent, as it was picked;
 * the page is almost black or almost white with a trace of it; the places are
 * its neighbours around the wheel; and now is amber, or the opposite side of the
 * wheel when the colour is itself close to amber, so now is never mistaken for
 * the accent.
 */
export function paletteFrom(
  current: LookAppearance,
  value: string,
  dark: boolean,
): LookAppearance {
  const seed = normalizeHex(value);
  if (seed === null) return current;
  const { h, s } = toHsl(seed);
  const grey = s < 0.08;
  const strong = grey ? 0.35 : Math.max(0.5, Math.min(0.9, s));
  const light = dark ? 0.8 : 0.36;
  const at = (turn: number, share = 1) => fromHsl(h + turn, strong * share, light);
  const fromAmber = Math.abs(((h - AMBER + 540) % 360) - 180);
  const nowHue = !grey && fromAmber < 45 ? h + 180 : AMBER;
  return withLook(
    {
      schemeId: CUSTOM_SCHEME_ID,
      background: fromHsl(h, grey ? 0 : Math.min(s, 0.45), dark ? 0.045 : 0.965),
      accent: seed,
    },
    {
      ...sizesOf(current),
      now: fromHsl(nowHue, 0.95, dark ? 0.72 : 0.36),
      places: places(at(0), at(-38), at(48), at(100), at(0, 0.35), [
        at(150),
        at(-75),
        at(200),
        at(24),
      ]),
      glow: dark ? "soft" : "off",
    },
  );
}

// ------------------------------------------------------------------ tokens

/** The most a hue may tint a card, and the ground of a glowing place. */
const CARD_TINT = 14;
const GROUND_TINT = 10;

/**
 * The largest share, in whole percent up to `most`, of ANY hue that can be mixed
 * into this surface while the text on it still clears 4.5:1. Measured against
 * the extreme on the ink's side (white on a dark scheme): no hue moves a surface
 * further toward the ink than that, so what holds for it holds for every colour.
 */
function tintShare(surface: string, tokens: Record<string, string>, most: number): number {
  const toward = isDarkBackground(tokens["--v2-page"]) ? "#FFFFFF" : "#000000";
  for (let share = most; share > 0; share -= 1) {
    const tinted = mixHex(surface, toward, share / 100);
    if (
      contrast(tokens["--v2-ink"], tinted) >= 4.5 &&
      contrast(tokens["--v2-ink-2"], tinted) >= 4.5
    ) {
      return share;
    }
  }
  return 0;
}

/** The lit card before any hue: mind.css's --mind-card-lit, the same mix. */
export function litCardOf(tokens: Record<string, string>): string {
  return mixHex(tokens["--v2-card"], tokens["--v2-card-2"], 0.45);
}

/**
 * Every custom property the root sets: the scheme's own tokens, then the ones a
 * look adds. For a browser that chose nothing this is tokensFor and nothing else.
 */
export function lookTokens(appearance: LookAppearance): Record<string, string> {
  const tokens = tokensFor(appearance);
  const look = resolveLook(appearance);
  const out: Record<string, string> = { ...tokens };

  const add = (name: string, colour: string, inkName = `${name}-ink`) => {
    const own = identityTokens(colour, tokens);
    out[name] = own["--v2-lane"];
    out[inkName] = own["--v2-ident"];
    return { mark: own["--v2-lane"], ink: own["--v2-ident"] };
  };
  if (look.now !== null) add("--v2-now", look.now);
  // A place's ink has a name of its own shape: with "-ink" at the end, a place
  // called "making ink" would have written over the text colour of "making".
  const hues = Object.entries(look.places).map(([key, colour]) =>
    key.startsWith("*")
      ? add(`--v2-spare-${key.slice(1)}`, colour)
      : add(`--v2-place-${key}`, colour, `--v2-ink-of-${key}`),
  );

  const card = tintShare(litCardOf(tokens), tokens, CARD_TINT);
  if (card < CARD_TINT) {
    // Each share mind.css uses, held under that one. Plain percentages, so no
    // browser has to work out a sum inside color-mix.
    out["--v2-tint"] = `${card}%`;
    out["--v2-tint-dot"] = `${Math.min(12, card)}%`;
    out["--v2-tint-low"] = `${Math.min(6, card)}%`;
    out["--v2-tint-faint"] = `${Math.min(2, card)}%`;
  }
  if (look.glow !== "off") {
    // A place's name is written in its own hue on a ground tinted with that hue,
    // which the text inks say nothing about, so every name is held as well.
    const ground = mixHex(tokens["--v2-page"], tokens["--v2-card"], 0.3);
    let wash = tintShare(tokens["--v2-card"], tokens, GROUND_TINT);
    const reads = () =>
      hues.every(({ mark, ink }) => contrast(ink, mixHex(ground, mark, wash / 100)) >= 4.5);
    while (wash > 0 && !reads()) wash -= 1;
    out["--v2-wash"] = `${wash}%`;
    out["--v2-wash-soft"] = `${wash / 2}%`;
  }
  return out;
}

/** The root's attributes. Each is left out at its plain value. */
export function lookAttributes(appearance: LookAppearance): Record<string, string | undefined> {
  const { glow, text, density } = resolveLook(appearance);
  return {
    "data-v2-glow": glow === "off" ? undefined : glow,
    "data-v2-text": text === "normal" ? undefined : text,
    "data-v2-density": density === "normal" ? undefined : density,
  };
}

// ----------------------------------------------------------------- what is kept

function objectOf(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      return objectOf(JSON.parse(value) as unknown);
    } catch {
      return null;
    }
  }
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function oneOf<T extends string>(values: readonly T[], value: unknown): T | undefined {
  return values.find((item) => item === value);
}

/**
 * What came out of storage, or out of the cookie. Both are text somebody could
 * have changed and both end up in a style attribute, so each part is checked on
 * its own and what does not check is dropped, never passed through.
 */
export function parseLook(value: unknown): LookAppearance {
  const appearance = parseAppearance(value);
  const raw = objectOf(objectOf(value)?.look);
  if (raw === null) return appearance;

  const look: Look = {
    glow: oneOf(GLOWS, raw.glow),
    text: oneOf(TEXT_SIZES, raw.text),
    density: oneOf(DENSITIES, raw.density),
  };
  if (appearance.schemeId === CUSTOM_SCHEME_ID && typeof raw.preset === "string") {
    look.preset = presetById(raw.preset)?.id;
  }
  if (typeof raw.name === "string") look.name = raw.name.trim().slice(0, MAX_NAME);
  look.now = normalizeHex(raw.now) ?? undefined;
  const kept: Record<string, string> = {};
  for (const [key, colour] of Object.entries(objectOf(raw.places) ?? {}).slice(0, MAX_PLACES)) {
    const hex = normalizeHex(colour);
    if (hex !== null && /^(\*[0-3]|[A-Za-z0-9_-]{1,40})$/.test(key)) kept[key] = hex;
  }
  look.places = kept;
  const out = withLook(appearance, look);
  return out.look === undefined ? appearance : out;
}

/**
 * The cookie the server paints the first frame from, as the old app does with
 * its theme. It is a picture of what storage holds, without the name, in
 * characters a cookie never has to escape.
 */
export const LOOK_COOKIE = "mb-v2-look";

const COOKIE_MAX = 3500;

export function encodeLook(appearance: LookAppearance): string {
  const look = { ...appearance.look, name: undefined };
  const pack = (value: LookAppearance) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const full = pack(withLook(appearance, look));
  if (full.length <= COOKIE_MAX) return full;
  // Too many places for a cookie: the page's own colours still come first.
  return pack(withLook(appearance, { ...look, places: undefined }));
}

export function decodeLook(value: string | undefined): LookAppearance {
  if (value === undefined || value.length > COOKIE_MAX) return DEFAULT_APPEARANCE;
  try {
    return parseLook(atob(value.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

/** The palettes the owner saved under a name. This browser only. */
export const PALETTES_STORAGE_KEY = "mb-v2-palettes";
export const MAX_PALETTES = 12;

export function parsePalettes(value: unknown): LookAppearance[] {
  let list: unknown = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const names = new Set<string>();
  return list
    .map(parseLook)
    .filter((item) => {
      const name = item.look?.name;
      if (name === undefined || names.has(name)) return false;
      names.add(name);
      return true;
    })
    .slice(0, MAX_PALETTES);
}
