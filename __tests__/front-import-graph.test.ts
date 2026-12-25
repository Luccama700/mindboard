// @vitest-environment node
// The pages a stranger may open read the invented sample and nothing else.
//
// /try and /welcome have no gate: anybody can open them, on the real site. What
// makes that safe is what they can reach. This walks every file they import, and
// every file those import, to the end, and fails if one of them is the module
// that knows about real data, a loader, a database client, a server action, or
// anything that could send something out.
//
// A type is not followed: `import type` is gone before the code runs. Every
// other form is (plain, re-export, `import()`, `require()`), and an import this
// cannot resolve is a failure, never a skip.
//
// NOT WALKED: app/layout.tsx, which wraps every page of the app. It draws the
// old app's dock for a person who is signed in, from that person's own session,
// and nothing for a stranger. These pages do not import it.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, test } from "vitest";

const ROOT = path.resolve(__dirname, "..").replace(/\\/g, "/");
const FRONT = "app/(front)";

/** What a file under these pages may import from outside the repo. */
const PACKAGES = new Set(["react", "react-dom", "next", "next/link", "next/font/google", "motion/react", "zod", "react-markdown", "remark-gfm"]);

/** Files, by path, that must never be reached. */
const FORBIDDEN_PATHS: readonly RegExp[] = [
  /^app\/lib\/v2\/source\.ts$/,
  /^app\/lib\/v2\/(local|live|store)\//,
  // messages.ts is only sentences; the rest of the folder sends them.
  /^app\/lib\/v2\/channel\/(?!messages\.ts$)/,
  // brain/parse.ts only reads text it is given; the rest of the folder fetches it.
  /^app\/lib\/brain\/(?!parse\.ts$)/,
  /^app\/lib\/(data|mcp|agent|account|secrets|snapshots\/planning-read)/,
  /^app\/(actions|api|auth)\//,
  /^utils\//,
];

/** Things in a file's own code that read a session, a secret or the network. */
function reachesOut(source: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression) && node.expression.text === "use server") {
      found.push("a server action");
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "fetch") {
      found.push("fetch()");
    }
    if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text;
      if (name === "env" && node.expression.getText(source) === "process") found.push("process.env");
      if (name === "sendBeacon") found.push("sendBeacon()");
      if (name === "fetch") found.push("fetch()");
    }
    if (ts.isIdentifier(node) && ["XMLHttpRequest", "WebSocket", "EventSource"].includes(node.text)) {
      found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Every specifier a file imports at run time, and any that is not a plain string. */
function runtimeImports(source: ts.SourceFile): string[] {
  const out: string[] = [];
  const text = (node: ts.Expression | undefined): string =>
    node !== undefined && ts.isStringLiteralLike(node) ? node.text : "<not a plain string>";
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const onlyTypes =
        clause !== undefined &&
        (clause.isTypeOnly ||
          (clause.name === undefined &&
            named !== undefined &&
            ts.isNamedImports(named) &&
            named.elements.length > 0 &&
            named.elements.every((element) => element.isTypeOnly)));
      if (!onlyTypes) out.push(text(node.moduleSpecifier));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && !node.isTypeOnly) {
      out.push(text(node.moduleSpecifier));
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      out.push(text(node.arguments[0]));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** A specifier inside the repo, as a repo path; null for a package. */
function resolveLocal(specifier: string, from: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = specifier.slice(2);
  else if (specifier.startsWith(".")) base = path.posix.join(path.posix.dirname(from), specifier);
  else return null;
  const tries = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
  const hit = tries.find((file) => existsSync(`${ROOT}/${file}`) && statSync(`${ROOT}/${file}`).isFile());
  if (hit === undefined) throw new Error(`${from} imports ${specifier}, which this walk cannot find`);
  return hit;
}

interface Walk {
  files: Set<string>;
  packages: Map<string, string>;
  /** Everything wrong, each with the chain of files that leads to it. */
  problems: string[];
}

function walk(entries: readonly string[]): Walk {
  const parent = new Map<string, string | null>(entries.map((file) => [file, null]));
  const packages = new Map<string, string>();
  const problems: string[] = [];
  const chain = (file: string): string => {
    const steps: string[] = [];
    for (let at: string | null | undefined = file; at != null; at = parent.get(at)) steps.unshift(at);
    return steps.join(" > ");
  };
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (FORBIDDEN_PATHS.some((pattern) => pattern.test(file))) problems.push(`forbidden file: ${chain(file)}`);
    if (!/\.tsx?$/.test(file)) continue;
    const source = ts.createSourceFile(file, readFileSync(`${ROOT}/${file}`, "utf8"), ts.ScriptTarget.Latest, true);
    for (const what of reachesOut(source)) problems.push(`${what}: ${chain(file)}`);
    for (const specifier of runtimeImports(source)) {
      const local = resolveLocal(specifier, file);
      if (local === null) {
        packages.set(specifier, file);
        if (!PACKAGES.has(specifier)) problems.push(`package ${specifier}: ${chain(file)}`);
      } else if (!parent.has(local)) {
        parent.set(local, file);
        queue.push(local);
      }
    }
  }
  return { files: new Set(parent.keys()), packages, problems };
}

/** Every file in the front pages' own folder, so a new page is held to this too. */
function frontFiles(dir = FRONT): string[] {
  return readdirSync(`${ROOT}/${dir}`, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? frontFiles(`${dir}/${entry.name}`)
      : /\.tsx?$/.test(entry.name)
        ? [`${dir}/${entry.name}`]
        : [],
  );
}

describe("the pages a stranger may open", () => {
  const front = walk(frontFiles());

  test("reach no source, no loader, no database client, no action and no network", () => {
    expect(front.problems).toEqual([]);
  });

  test("the walk is a real one: it goes through the board to its engine and the fixtures", () => {
    for (const file of [
      `${FRONT}/try/page.tsx`,
      `${FRONT}/welcome/page.tsx`,
      `${FRONT}/layout.tsx`,
      "app/v2/_components/mind/mind-pane.tsx",
      "app/v2/_components/mind/use-mind-board.ts",
      "app/lib/v2/mind/store.ts",
      "app/lib/v2/fixtures/sample-mind.ts",
      "app/lib/v2/plan/planner.ts",
    ]) {
      expect(front.files.has(file), file).toBe(true);
    }
  });

  test("what sends something out is seen however it is written", () => {
    const seen = (code: string) => reachesOut(ts.createSourceFile("x.ts", code, ts.ScriptTarget.Latest, true));
    for (const code of ['fetch("/a")', 'window.fetch("/a")', 'globalThis.fetch("/a")', 'navigator.sendBeacon("/a")', 'new WebSocket("/a")', "process.env.KEY", '"use server";']) {
      expect(seen(code), code).not.toEqual([]);
    }
    expect(seen('localStorage.getItem("a")')).toEqual([]);
  });

  test("the walk does find a source and a database client where there is one", () => {
    const desk = walk(["app/v2/desk/page.tsx"]).problems.join("\n");
    expect(desk).toContain("app/lib/v2/source.ts");
    const old = walk(["app/page.tsx"]).problems.join("\n");
    expect(old).toContain("package @supabase/");
    expect(old).toContain("utils/supabase/server.ts");
  });
});
