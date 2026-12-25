// @vitest-environment jsdom
//
// The look: place colours, now, glow, text size, spacing, ready made and saved
// palettes. Every colour in it is the owner's to pick, so what is held here is
// arithmetic and not taste: text clears 4.5:1 whatever is picked, a browser that
// chose nothing gets nothing new, and what comes out of storage or a cookie is
// checked before it reaches a style attribute.

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  APPEARANCE_COPY,
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  contrast,
  mixHex,
  tokensFor,
} from "@/app/lib/v2/view/appearance";
import {
  DENSITY_NAMES,
  GLOW_NAMES,
  LOOK_COOKIE,
  LOOK_COPY,
  PALETTES_STORAGE_KEY,
  PRESETS,
  TEXT_NAMES,
  activePreset,
  choosePreset,
  decodeLook,
  encodeLook,
  litCardOf,
  lookAttributes,
  lookTokens,
  named,
  paletteFrom,
  parseLook,
  parsePalettes,
  pickDensity,
  pickGlow,
  pickMain,
  pickNow,
  pickPlace,
  pickText,
  placeColour,
  placeKey,
  placeStyle,
  resolveLook,
  wear,
  type LookAppearance,
} from "@/app/lib/v2/view/look";
import { OUT, build } from "../scripts/v2-text-size.mjs";

const NIGHT = PRESETS[0];
const night = choosePreset(DEFAULT_APPEARANCE, NIGHT);
const custom = (background: string, accent: string): LookAppearance => ({
  schemeId: "custom",
  background,
  accent,
});

describe("a browser that chose nothing", () => {
  test("gets the scheme's tokens and not one more", () => {
    expect(lookTokens(DEFAULT_APPEARANCE)).toEqual(tokensFor(DEFAULT_APPEARANCE));
    expect(Object.values(lookAttributes(DEFAULT_APPEARANCE))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("the ready made palettes", () => {
  test("hold a night sky, a plain black and purple, a paper and a light one", () => {
    expect(PRESETS.map((preset) => preset.name)).toEqual([
      "Night sky",
      "Black and purple",
      "Paper",
      "Daylight",
      "Night indigo",
      "Graphite and teal",
    ]);
    const plain = resolveLook(choosePreset(night, PRESETS[1]));
    expect(plain).toMatchObject({ now: null, places: {}, glow: "off" });
  });

  test("are recognised while they are on, and not once a colour was changed", () => {
    for (const preset of PRESETS) {
      const on = choosePreset(DEFAULT_APPEARANCE, preset);
      expect(activePreset(on)?.id).toBe(preset.id);
      expect(activePreset(parseLook(JSON.stringify(on)))?.id).toBe(preset.id);
      expect(activePreset(pickNow(on, "#123456"))).toBeNull();
      expect(activePreset(pickMain(on, "background", "#123456"))).toBeNull();
    }
  });

  test("keep the text size and the spacing that were on", () => {
    const large = pickDensity(pickText(DEFAULT_APPEARANCE, "large"), "compact");
    expect(resolveLook(choosePreset(large, NIGHT))).toMatchObject({
      text: "large",
      density: "compact",
    });
  });

  test("fill in what a changed one does not say", () => {
    const changed = pickMain(night, "background", "#101820");
    expect(resolveLook(changed)).toMatchObject({ background: "#101820", now: NIGHT.now });
    expect(resolveLook(changed).places).toEqual(NIGHT.places);
  });
});

describe("the contrast guard", () => {
  const backgrounds = [
    "#000000", "#07060B", "#171A3D", "#3A3A3A", "#5A5A5A", "#707070", "#777777",
    "#808080", "#9A9A9A", "#C0C0C0", "#F6F3EC", "#FFFFFF", "#7A1F1F", "#1F7A3A",
    "#C9A227", "#2A6FDB",
  ];
  const colours = [
    "#FFFFFF", "#000000", "#808080", "#1E3A8A", "#FDE047", "#FF0000", "#00FF00", "#FFC27A",
  ];

  test("holds for now, for every place and on every tinted card, whatever is picked", () => {
    const bad: string[] = [];
    const need = (what: string, a: string, b: string, min: number) => {
      const ratio = contrast(a, b);
      if (ratio < min) bad.push(`${what}: ${ratio.toFixed(2)}`);
    };
    for (const background of backgrounds) {
      for (const accent of colours) {
        for (const colour of colours) {
          const at = `${background} ${accent} ${colour}`;
          const look = pickPlace(pickNow(custom(background, accent), colour), "home", colour);
          const tokens = lookTokens({ ...look, look: { ...look.look, glow: "full" } });
          const page = tokens["--v2-page"];
          const card = tokens["--v2-card"];
          for (const [mark, ink] of [
            ["--v2-now", "--v2-now-ink"],
            ["--v2-place-home", "--v2-ink-of-home"],
          ]) {
            for (const surface of [page, card]) {
              need(`${at} ${mark}`, tokens[mark], surface, 3);
              need(`${at} ${ink}`, tokens[ink], surface, 4.5);
            }
          }
          // Room view while it is on: the ink on the accent's own tint.
          const pressed = Number.parseInt(tokens["--v2-tint"] ?? "16%", 10) / 100;
          need(`${at} a pressed button`, tokens["--v2-ink"], mixHex(card, tokens["--v2-accent"], pressed), 4.5);
          const share = Number.parseInt(tokens["--v2-tint"] ?? "14%", 10) / 100;
          const wash = Number.parseInt(tokens["--v2-wash"], 10) / 100;
          const lit = mixHex(litCardOf(tokens), tokens["--v2-place-home"], share);
          const ground = mixHex(mixHex(page, card, 0.3), tokens["--v2-place-home"], wash);
          for (const ink of ["--v2-ink", "--v2-ink-2"]) {
            need(`${at} ${ink} on a lit card`, tokens[ink], lit, 4.5);
            need(`${at} ${ink} on a glowing place`, tokens[ink], ground, 4.5);
          }
          need(`${at} name on its place`, tokens["--v2-ink-of-home"], ground, 4.5);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test("leaves the full tint alone on every ready made palette", () => {
    for (const preset of PRESETS) {
      expect(lookTokens(choosePreset(DEFAULT_APPEARANCE, preset))["--v2-tint"]).toBeUndefined();
    }
  });
});

describe("a place", () => {
  test("names tokens and never a colour, so the server's markup fits every palette", () => {
    expect(placeStyle("home")["--mind-place"]).toMatch(/^var\(--v2-place-home, var\(--v2-spare-\d\)\)$/);
  });

  test("whose id is not a plain word cannot write anything into the style", () => {
    const nasty = 'a); background: url("//x")';
    expect(placeKey(nasty)).toMatch(/^x[a-z0-9]+$/);
    const tokens = lookTokens(pickPlace(DEFAULT_APPEARANCE, nasty, "#FF0000"));
    expect(Object.keys(tokens).every((key) => /^--[\w-]+$/.test(key))).toBe(true);
  });
});

describe("two places whose names run into each other", () => {
  test("keep their own colours", () => {
    const making = pickPlace(DEFAULT_APPEARANCE, "making", "#FF8800");
    const both = pickPlace(making, "making-ink", "#3344FF");
    const alone = lookTokens(making);
    const names = (id: string) =>
      Object.values(placeStyle(id)).map((value) => /^var\((--[\w-]+)/.exec(value)?.[1] ?? "");
    for (const name of names("making")) {
      expect(alone[name]).toBeDefined();
      expect(lookTokens(both)[name]).toBe(alone[name]);
    }
  });

  test("and a place called like something every object has takes no colour from it", () => {
    expect(placeColour(resolveLook(DEFAULT_APPEARANCE), "constructor")).toBeNull();
  });
});

describe("the colour sheet", () => {
  const css = readFileSync("app/v2/colors.css", "utf8");

  // Safari was never run, so nothing here rests on it working out a sum inside
  // color-mix: the root hands over plain percentages.
  test("does no sums inside a colour mix", () => {
    expect(css).not.toMatch(/--v2-glow-share:\s*calc/);
    expect(css).not.toMatch(/color-mix\([^;]*\b(min|calc)\(/);
    const tokens = lookTokens(pickGlow(custom("#5A5A5A", "#FFFFFF"), "soft"));
    for (const name of Object.keys(tokens).filter((key) => /--v2-(tint|wash)/.test(key))) {
      expect(tokens[name]).toMatch(/^\d+(\.\d+)?%$/);
    }
  });

  test("tints no card that was plain before, on a page with less room for a tint", () => {
    const rule = /\[style\*="--v2-tint"\] \.v2-mind-card\[data-tinted\]([^{]*)\{/.exec(css);
    expect(rule?.[1]).toContain("[data-light]");
  });
});

describe("a palette from one colour", () => {
  test.each(["#A78BFA", "#FFB020", "#0B1026", "#808080", "#FFFFFF", "#00FF00"])(
    "%s makes a dark one and a light one, with now apart from the accent",
    (seed) => {
      for (const dark of [true, false]) {
        const made = resolveLook(paletteFrom(DEFAULT_APPEARANCE, seed, dark));
        expect(made.accent).toBe(seed);
        expect(contrast(made.background, dark ? "#FFFFFF" : "#000000")).toBeGreaterThan(15);
        expect(made.now).not.toBeNull();
        expect(made.now).not.toBe(seed);
        expect(new Set(Object.values(made.places)).size).toBeGreaterThan(5);
      }
    },
  );
});

describe("what is kept", () => {
  const full = named(
    pickText(pickPlace(pickNow(night, "#00FF88"), "garden", "#3366FF"), "larger"),
    "  Mine  ",
  );

  test("comes back as it went in, from storage", () => {
    expect(full.look?.name).toBe("Mine");
    expect(parseLook(JSON.stringify(full))).toEqual(full);
  });

  test("comes back from the cookie without its name, in plain cookie characters", () => {
    expect(encodeLook(full)).toMatch(/^[\w-]+$/);
    expect(decodeLook(encodeLook(full))).toEqual({
      ...full,
      look: { ...full.look, name: undefined },
    });
    expect(encodeLook(full)).toBe(encodeLook(named(full, "Other")));
  });

  test("stays inside a cookie however many places there are", () => {
    let many: LookAppearance = night;
    for (let i = 0; i < 200; i += 1) many = pickPlace(many, `place-with-a-long-name-${i}`, "#112233");
    expect(encodeLook(many).length).toBeLessThan(3600);
    expect(resolveLook(decodeLook(encodeLook(many))).background).toBe("#000000");
  });

  test.each([undefined, "", "%%%", "e30", "a".repeat(9000)])("is the default for the cookie %s", (value) => {
    expect(decodeLook(value)).toEqual(DEFAULT_APPEARANCE);
  });

  test("drops each part that does not check, and keeps the rest", () => {
    expect(
      parseLook({
        schemeId: "paper-ink",
        look: {
          now: "red;}",
          glow: "blinding",
          text: "large",
          density: 4,
          preset: "night-sky",
          places: { home: "#abc", "a;b": "#abcdef", people: "url(x)" },
        },
      }),
    ).toEqual({
      schemeId: "paper-ink",
      background: null,
      accent: null,
      look: { text: "large", places: { home: "#AABBCC" } },
    });
  });

  test("reads a list of saved palettes, without the nameless and the doubles", () => {
    const list = [full, night, full, "nonsense", named(DEFAULT_APPEARANCE, "Plain")];
    expect(parsePalettes(JSON.stringify(list)).map((item) => item.look?.name)).toEqual([
      "Mine",
      "Plain",
    ]);
    expect(parsePalettes("{")).toEqual([]);
  });

  test("a saved palette is worn with the sizes that are on now", () => {
    expect(resolveLook(wear(pickText(DEFAULT_APPEARANCE, "large"), full)).text).toBe("large");
  });
});

describe("the text size sheet", () => {
  test("widens the calendar's hours and its all day bars with their text", () => {
    expect(build()).toMatch(/--v2-cal-gutter: calc\(46px \* var\(--v2-type\)\)/);
    expect(readFileSync("app/v2/colors.css", "utf8")).toMatch(
      /\[data-v2-text\] \.v2-cal-allday \{\s*grid-auto-rows: calc\(22px \* var\(--v2-type\)\)/,
    );
  });

  test("is up to date: if not, run node scripts/v2-text-size.mjs", () => {
    expect(readFileSync(OUT, "utf8").replace(/\r\n/g, "\n")).toBe(build());
  });
});

describe("on the page", () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
    document.cookie = `${LOOK_COOKIE}=; path=/v2; max-age=0`;
    document.head.innerHTML = "";
  });

  const rootEl = () => document.querySelector("[data-v2-root]") as HTMLElement;

  const open = async (board?: Record<string, string>) => {
    const { AppearanceRoot, AppearanceTrigger } = await import(
      "@/app/v2/_components/appearance-root"
    );
    render(
      createElement(
        AppearanceRoot,
        null,
        createElement(AppearanceTrigger, { variant: "header" }),
        ...Object.entries(board ?? {}).map(([id, name]) =>
          createElement("section", { key: id, "data-mind-region": id, "aria-label": name }),
        ),
      ),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: APPEARANCE_COPY.open }));
    });
    return screen.getByRole("dialog");
  };
  const press = async (name: string) => {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
  };
  const pick = async (label: string, value: string) => {
    await act(async () => {
      fireEvent.change(screen.getByLabelText(label, { selector: "input" }), { target: { value } });
    });
  };

  test("the server paints what the cookie says, so there is nothing to flash", async () => {
    const { AppearanceRoot } = await import("@/app/v2/_components/appearance-root");
    const paper = pickText(choosePreset(DEFAULT_APPEARANCE, PRESETS[2]), "large");
    const props = { initial: decodeLook(encodeLook(paper)), children: null };
    const html = renderToString(createElement(AppearanceRoot, props, "desk"));
    expect(html).toContain("--v2-page:#F6F3EC");
    expect(html).toContain('data-v2-text="large"');
    expect(html).toContain("--v2-now:");
  });

  test("one press on a palette paints it, keeps it and tells the phone's bars", async () => {
    document.head.innerHTML = '<meta name="theme-color" content="#123456">';
    await open();
    await press("Daylight");
    expect(rootEl().style.getPropertyValue("--v2-page")).toBe("#FFFFFF");
    expect(parseLook(localStorage.getItem(APPEARANCE_STORAGE_KEY)).look?.preset).toBe("daylight");
    expect(document.querySelector("meta")?.getAttribute("content")).toBe("#FFFFFF");
  });

  test("offers the places that are on the board, by their names", async () => {
    await open({ making: "Making things", r7: "Garden" });
    await pick("Garden", "#00aa55");
    expect(rootEl().style.getPropertyValue("--v2-place-r7")).toBe("#00AA55");
    expect(screen.queryByLabelText("projects")).toBeNull();
  });

  test("offers the board this desk keeps while another layout is open, and never another one", async () => {
    const board = (id: string, name: string) =>
      JSON.stringify({
        version: 1,
        regions: [{ id, name, private: false, col: 1, row: 1, cols: 12, collapsed: false }],
        cards: [], tray: [], links: {}, muted: [],
      });
    localStorage.setItem("mb-v2-mind", board("old", "Somebody else"));
    localStorage.setItem("mb-v2-mind-sample", board("invented", "Invented"));
    localStorage.setItem("mb-v2-mind:me", board("garden", "Garden"));
    const { boardPlaces } = await import("@/app/v2/_components/look-places");
    const names = (key: string | null) => {
      const root = document.createElement("div");
      if (key !== null) root.innerHTML = `<h1 data-mind-key="${key}"></h1>`;
      return boardPlaces(root).map((place) => place.name);
    };
    expect(names("mb-v2-mind:me")).toContain("Garden");
    expect(names("mb-v2-mind-sample")).toContain("Invented");
    const first = ["projects", "topics", "areas", "people", "loose"];
    expect(names("mb-v2-mind:nobody-yet")).toEqual(first);
    expect(names(null)).toEqual(first);
  });

  test("the page behind the desk is the desk's colour, light or dark", async () => {
    await open();
    const behind = () => [...document.querySelectorAll("style")].map((node) => node.textContent).join("");
    expect(behind()).toContain("background:#000000");
    expect(behind()).toContain("color-scheme:dark");
    await press("Paper");
    expect(behind()).toContain("background:#F6F3EC");
    expect(behind()).toContain("color-scheme:light");
  });

  test("a reset takes the cookie away even from a page that cannot see it", async () => {
    await open();
    await press("Daylight");
    const set = vi.spyOn(document, "cookie", "set");
    await press(APPEARANCE_COPY.reset);
    expect(set.mock.calls.map(([text]) => text).join()).toMatch(/mb-v2-look=.*max-age=0/);
    set.mockRestore();
  });

  test("Light starts from the accent on screen, not from a colour picked before it", async () => {
    await open();
    await pick(LOOK_COPY.oneColour, "#ff8800");
    await press("Paper");
    await press(LOOK_COPY.light);
    expect(resolveLook(parseLook(localStorage.getItem(APPEARANCE_STORAGE_KEY))).accent).toBe("#4338CA");
  });

  test("the preview shows the place whose colour was just changed, whichever it is", async () => {
    await open({ a: "First", b: "Second", c: "Third" });
    const drawn = () =>
      [...document.querySelectorAll(".v2-look-preview .v2-mind-region-name")].map((node) => node.textContent);
    expect(drawn()).toEqual(["First", "Second"]);
    await pick("Third", "#00aa55");
    expect(drawn()).toEqual(["Third", "First"]);
  });

  test("Save without a name says what is missing", async () => {
    await open();
    await press(LOOK_COPY.save);
    expect(screen.getByRole("status").textContent).toBe(LOOK_COPY.noName);
    expect(document.activeElement).toBe(screen.getByLabelText(LOOK_COPY.name));
  });

  test("sets glow, text size and spacing on the root, and back again", async () => {
    await open();
    await press(GLOW_NAMES.full);
    await press(TEXT_NAMES.larger);
    await press(DENSITY_NAMES.compact);
    expect(rootEl().dataset).toMatchObject({ v2Glow: "full", v2Text: "larger", v2Density: "compact" });
    await press(LOOK_COPY.undo);
    expect(rootEl().dataset.v2Glow).toBeUndefined();
    expect(rootEl().dataset.v2Text).toBeUndefined();
    expect(screen.queryByRole("button", { name: LOOK_COPY.undo })).toBeNull();
    await press("Night sky");
    await press(APPEARANCE_COPY.reset);
    expect(rootEl().dataset.v2Scheme).toBe("black-purple");
    expect(rootEl().style.getPropertyValue("--v2-now")).toBe("");
  });

  test("makes a palette from one colour", async () => {
    await open();
    await pick(LOOK_COPY.oneColour, "#22cc88");
    await press(LOOK_COPY.light);
    expect(rootEl().style.getPropertyValue("--v2-ink")).not.toBe("#FAF8FF");
    const stored = resolveLook(parseLook(localStorage.getItem(APPEARANCE_STORAGE_KEY)));
    expect(stored.accent).toBe("#22CC88");
    expect(contrast(stored.background, "#000000")).toBeGreaterThan(15);
  });

  test("saves a palette by name, puts it on again and removes it", async () => {
    const panel = await open();
    await press("Paper");
    await pick(LOOK_COPY.name, "Sunday");
    await press(LOOK_COPY.save);
    expect(parsePalettes(localStorage.getItem(PALETTES_STORAGE_KEY))).toHaveLength(1);
    await press("Night sky");
    await press("Sunday");
    expect(rootEl().style.getPropertyValue("--v2-page")).toBe("#F6F3EC");
    expect(
      within(panel).getByRole("button", { name: "Sunday" }).getAttribute("aria-pressed"),
    ).toBe("true");
    await press(`${LOOK_COPY.remove} Sunday`);
    expect(parsePalettes(localStorage.getItem(PALETTES_STORAGE_KEY))).toEqual([]);
  });

  test("never says a colour is saved when the browser refused it", async () => {
    const panel = await open();
    expect(panel.textContent).toContain(APPEARANCE_COPY.stored);
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    await press("Daylight");
    setItem.mockRestore();
    expect(rootEl().style.getPropertyValue("--v2-page")).toBe("#FFFFFF");
    expect(panel.textContent).not.toContain(APPEARANCE_COPY.stored);
    expect(panel.textContent).toContain(LOOK_COPY.notSaved);
    await press("Paper");
    expect(panel.textContent).toContain(APPEARANCE_COPY.stored);
  });

  test("says so when the browser will not save a palette", async () => {
    await open();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    await pick(LOOK_COPY.name, "Sunday");
    await press(LOOK_COPY.save);
    setItem.mockRestore();
    expect(screen.getByRole("status").textContent).toBe(LOOK_COPY.notSaved);
  });

  test("follows a choice made in another tab", async () => {
    await open();
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: APPEARANCE_STORAGE_KEY, newValue: JSON.stringify(night) }),
      );
    });
    expect(rootEl().style.getPropertyValue("--v2-now")).toBe(NIGHT.now);
  });

  test("a tab that slept wears the colours chosen elsewhere, and does not save its old ones over them", async () => {
    await open();
    await press("Paper");
    // Chosen in another tab. A phone's sleeping tab gets no storage event.
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(night));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(rootEl().style.getPropertyValue("--v2-now")).toBe(NIGHT.now);
  });

  test("a colour the browser refused to keep is still on when the page comes back", async () => {
    await open();
    await press("Paper");
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    await press("Daylight");
    setItem.mockRestore();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(rootEl().style.getPropertyValue("--v2-page")).toBe("#FFFFFF");
  });

  test("a palette saved in another tab since the panel opened is kept", async () => {
    await open();
    localStorage.setItem(PALETTES_STORAGE_KEY, JSON.stringify([named(night, "Monday")]));
    await pick(LOOK_COPY.name, "Sunday");
    await press(LOOK_COPY.save);
    const names = parsePalettes(localStorage.getItem(PALETTES_STORAGE_KEY)).map((item) => item.look?.name);
    expect(names).toEqual(["Monday", "Sunday"]);
  });

  test("uses no em dash and no en dash", () => {
    const words = [
      ...Object.values(LOOK_COPY),
      ...PRESETS.map((preset) => preset.name),
      ...Object.values({ ...GLOW_NAMES, ...TEXT_NAMES, ...DENSITY_NAMES }),
    ];
    for (const word of words) expect(word).not.toMatch(/[\u2013\u2014]/);
  });
});
