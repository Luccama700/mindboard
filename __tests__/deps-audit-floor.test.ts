import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Production advisories cleared by non-major bumps (npm audit --omit=dev, 2026-12-23):
//   hono < 4.13.26                    GHSA-fchq-xxfc-3c5m
//   @hono/node-server 2.0.0 - 2.1.5   GHSA-jpvv-r467-5p4w, GHSA-qv5m-9pm6-hqp3
//   semver 7.0.0 - 7.8.5 (via sharp)  GHSA-rfgr-cjwv-66j6
// This keeps the lockfile from sliding back below the patched versions.

type Lock = { packages: Record<string, { version?: string; dev?: boolean }> };

const lock: Lock = JSON.parse(readFileSync(join(__dirname, "..", "package-lock.json"), "utf8"));

function cmp(a: string, b: string): number {
  const pa = a.split("-")[0].split(".").map(Number);
  const pb = b.split("-")[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

function prodCopies(name: string): Array<[string, string]> {
  return Object.entries(lock.packages)
    .filter(([path, meta]) => path.endsWith(`node_modules/${name}`) && !meta.dev && meta.version)
    .map(([path, meta]) => [path, meta.version as string]);
}

describe("production dependency floors", () => {
  const floors: Array<[string, string, string]> = [
    ["hono", "4.13.26", "5.0.0"],
    ["@hono/node-server", "2.1.6", "3.0.0"],
  ];

  for (const [name, min, below] of floors) {
    it(`${name} is at least ${min} and stays below ${below}`, () => {
      const copies = prodCopies(name);
      expect(copies.length).toBeGreaterThan(0);
      for (const [path, version] of copies) {
        expect(cmp(version, min), `${path}@${version}`).toBeGreaterThanOrEqual(0);
        expect(cmp(version, below), `${path}@${version}`).toBeLessThan(0);
      }
    });
  }

  it("every production semver 7.x is past 7.8.5", () => {
    const copies = prodCopies("semver").filter(([, v]) => v.startsWith("7."));
    expect(copies.length).toBeGreaterThan(0);
    for (const [path, version] of copies) {
      expect(cmp(version, "7.8.6"), `${path}@${version}`).toBeGreaterThanOrEqual(0);
    }
  });
});
