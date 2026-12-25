// The look verdict's light levels: how lit a Mind card is, from the days
// since its note was touched, and that the pane marks concern cards with it.
// Colours and glow are CSS and are judged in the renders, not here.
//
// EVERYTHING HERE IS INVENTED.

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { lightLevel } from "@/app/v2/_components/mind/faces";

const NOW = "2026-03-12T10:20:00.000Z";
const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * 86_400_000).toISOString();

describe("lightLevel", () => {
  test("lit today, warm 1 to 3 days, cooling 4 to 8, left alone from 9", () => {
    expect(lightLevel(daysAgo(0), NOW)).toBe(3);
    expect(lightLevel(daysAgo(1), NOW)).toBe(2);
    expect(lightLevel(daysAgo(3), NOW)).toBe(2);
    expect(lightLevel(daysAgo(4), NOW)).toBe(1);
    expect(lightLevel(daysAgo(8), NOW)).toBe(1);
    expect(lightLevel(daysAgo(9), NOW)).toBe(0);
    expect(lightLevel(daysAgo(40), NOW)).toBe(0);
  });

  test("says nothing when it cannot tell", () => {
    expect(lightLevel(null, NOW)).toBeNull();
    expect(lightLevel("not a time", NOW)).toBeNull();
    // A note from the future is lit, not negative.
    expect(lightLevel("2026-03-13T08:00:00.000Z", NOW)).toBe(3);
  });
});

describe("mind.css", () => {
  const css = readFileSync(path.join(process.cwd(), "app/v2/mind.css"), "utf8");
  test("draws all four levels, and the glow only behind its switch", () => {
    for (const level of ["0", "1", "2", "3"]) expect(css).toContain(`[data-light="${level}"]`);
    const shadows = css.split("\n").filter((line) => line.includes("box-shadow:") && !line.includes("transition"));
    for (const line of shadows) expect(line.trim().startsWith("box-shadow")).toBe(true);
    // Every box-shadow rule with a glow sits under [data-mind-glow].
    const glowRules = css.match(/[^}]*\{[^}]*box-shadow:[^}]*\}/g) ?? [];
    for (const rule of glowRules) expect(rule).toMatch(/\[data-mind-glow\]/);
  });

  test("dims no text with opacity but the focus", () => {
    const opacities = css.match(/[^}]*\{[^}]*\bopacity:\s*0?\.\d+[^}]*\}/g) ?? [];
    for (const rule of opacities) expect(rule).toMatch(/data-dimmed/);
  });
});
