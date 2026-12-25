import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import {
  crashProblem,
  nightReportLines,
  reportSnippet,
  shouldWriteNightReport,
  unansweredCount,
} from "../overnight/lib.mjs";

// Bug B4 (audit 2026-12-23, known-bugs F4): a failed decline write was
// reported as "approach FAILED", and a night where triage itself failed (or
// simply had nothing to do) wrote no report at all, so a dead night looked
// exactly like a quiet one.

const task = (title: string) => ({ id: `id-${title}`, title });

describe("nightReportLines", () => {
  test("a failed decline write never renders as 'approach FAILED'", () => {
    const lines = nightReportLines({
      lifeProposed: [{ task: task("Renew library card"), ok: false, declined: true, writeFailed: true }],
    });
    expect(lines.join("\n")).not.toMatch(/approach FAILED/);
    expect(lines).toEqual(["- triage write FAILED (decline): Renew library card"]);
  });

  test("an outcome marked declined but not ok is still not an approach failure", () => {
    const lines = nightReportLines({
      lifeProposed: [{ task: task("Water the ferns"), ok: false, declined: true }],
    });
    expect(lines.join("\n")).not.toMatch(/approach FAILED/);
  });

  test("a failed approach write says so", () => {
    const lines = nightReportLines({
      lifeProposed: [{ task: task("Compare bike locks"), ok: false, declined: false, writeFailed: true }],
    });
    expect(lines).toEqual(["- triage write FAILED (approach): Compare bike locks"]);
  });

  test("an empty night still writes one line", () => {
    const lines = nightReportLines({});
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^- ran, 0 proposals/);
  });

  test("a night whose triage failed reports the failure, not silence", () => {
    const lines = nightReportLines({ problems: ["triage FAILED: no tokens returned"] });
    expect(lines).toEqual(["- triage FAILED: no tokens returned"]);
  });

  test("ordinary outcomes keep their usual lines", () => {
    const lines = nightReportLines({
      planned: [{ task: task("Add export"), ok: true }],
      built: [{ task: task("Fix footer"), ok: true, branch: "ai/fix-footer-1234abcd" }],
      lifeProposed: [
        { task: task("Find a dentist"), ok: true, approach: "search" },
        { task: task("Paint the shed"), ok: true, declined: true, reason: "needs hands" },
      ],
      lifeDone: [{ task: task("Find a dentist"), ok: false }],
    });
    expect(lines).toEqual([
      "- plan ready: Add export",
      "- build pushed (ai/fix-footer-1234abcd): Fix footer",
      "- approach proposed: Find a dentist",
      "- declined: Paint the shed (needs hands)",
      "- life task FAILED: Find a dentist",
    ]);
  });

  test("long or multi-line text stays on one line", () => {
    const reason = "needs a car\nand a free afternoon, ".repeat(10);
    const lines = nightReportLines({
      lifeProposed: [{ task: task("Collect the sofa"), ok: true, declined: true, reason }],
      problems: [`triage FAILED: ${"timeout\n\n".repeat(60)}`],
    });
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).not.toMatch(/\n/);
    expect(lines[1]).toMatch(/^- declined: Collect the sofa \(.+\.\.\.\)$/);
  });

  test("a task title with a line break stays on one line", () => {
    const lines = nightReportLines({ planned: [{ task: task("Fix footer\n- fake entry"), ok: true }] });
    expect(lines).toEqual(["- plan ready: Fix footer - fake entry"]);
  });

  test("reportSnippet caps length", () => {
    expect(reportSnippet("a".repeat(100), 20)).toHaveLength(20);
    expect(reportSnippet("  short  ", 20)).toBe("short");
  });

  test("no em or en dashes in the report", () => {
    const lines = nightReportLines({
      lifeProposed: [{ task: task("Paint the shed"), ok: true, declined: true, reason: "" }],
    });
    expect(lines.join("\n")).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("crashProblem", () => {
  test("a crashed run reports one line naming the error", () => {
    const problem = crashProblem(new Error("upstream 503"));
    expect(problem).toBe("run FAILED: upstream 503");
    expect(nightReportLines({ problems: [problem] })).toEqual(["- run FAILED: upstream 503"]);
  });

  test("a multi-line or non-Error throw still yields one short line", () => {
    expect(crashProblem(new Error("boom\n    at somewhere\n".repeat(40)))).not.toMatch(/\n/);
    expect(crashProblem(new Error("x".repeat(500))).length).toBeLessThanOrEqual(212);
    expect(crashProblem("plain string")).toBe("run FAILED: plain string");
    expect(crashProblem(undefined)).toBe("run FAILED: unknown error");
  });
});

describe("unansweredCount", () => {
  const queue = [task("Find a plumber"), task("Compare kettles")];
  const verdict = (t: { id: string }) => ({ id: t.id, feasible: true, approach: "search" });

  test("counts the tasks the triage answer left out", () => {
    expect(unansweredCount(queue, [])).toBe(2);
    expect(unansweredCount(queue, [verdict(queue[0])])).toBe(1);
    expect(unansweredCount(queue, queue.map(verdict))).toBe(0);
  });

  test("two verdicts for one task don't hide the missing one", () => {
    expect(unansweredCount(queue, [verdict(queue[0]), verdict(queue[0])])).toBe(1);
  });
});

describe("shouldWriteNightReport", () => {
  const empty = { planned: [], built: [], lifeProposed: [], lifeDone: [], problems: [] };

  test("the scheduled nightly run (flagless) writes even when empty", () => {
    expect(shouldWriteNightReport(empty, { poll: false, argv: [] })).toBe(true);
    expect(shouldWriteNightReport(empty, { poll: false, argv: ["--dry"] })).toBe(true);
  });

  test("an empty on-demand or narrowed run writes nothing to the Inbox", () => {
    expect(shouldWriteNightReport(empty, { poll: true, argv: ["--if-requested"] })).toBe(false);
    expect(shouldWriteNightReport(empty, { poll: false, argv: ["--life-only"] })).toBe(false);
    expect(shouldWriteNightReport(empty, { poll: false, argv: ["--plan-only"] })).toBe(false);
  });

  test("any outcome or problem is always reported, whatever the run", () => {
    const failed = { ...empty, problems: ["triage FAILED: auth"] };
    expect(shouldWriteNightReport(failed, { poll: true, argv: ["--if-requested"] })).toBe(true);
    expect(shouldWriteNightReport(failed, { poll: false, argv: ["--life-only"] })).toBe(true);
    const proposed = { ...empty, lifeProposed: [{ task: task("Book a haircut"), ok: true }] };
    expect(shouldWriteNightReport(proposed, { poll: true, argv: ["--if-requested"] })).toBe(true);
  });
});

// run.mjs spawns processes on import, so its wiring is checked as source.
describe("run.mjs wiring", () => {
  const src = readFileSync(join(__dirname, "..", "overnight", "run.mjs"), "utf8");
  const nightReport = src.slice(src.indexOf("async function nightReport("));
  const body = nightReport.slice(0, nightReport.search(/\r?\n\}\r?\n/));

  test("nightReport builds its lines with nightReportLines and never returns early", () => {
    expect(body).toMatch(/nightReportLines\(/);
    expect(body).not.toMatch(/\breturn;/);
  });

  test("a failed triage write records which write it was", () => {
    expect(src).toMatch(/ok: false, declined: !verdict\.feasible, writeFailed: true/);
  });

  test("a failed triage call is passed to the report", () => {
    expect(src).toMatch(/problems\.push\(`triage FAILED/);
    expect(src).toMatch(/triagePhase\(allTasks, codeGroupId, state, night\.lifeProposed, night\.problems\)/);
    expect(src).toMatch(/await nightReport\(night\)/);
  });

  test("a run that crashes still writes its report (escape from main)", () => {
    const fatal = src.slice(src.lastIndexOf(".catch(async (error) => {"));
    expect(fatal.length).toBeLessThan(src.length);
    expect(fatal).toMatch(/night\.problems\.push\(crashProblem\(error\)\)/);
    expect(fatal).toMatch(/await nightReport\(night\)/);
    // Only after a real MCP session, only once, and never for idle polls.
    expect(fatal).toMatch(/isNight && connected && !reported/);
    expect(fatal.indexOf("nightReport(night)")).toBeLessThan(fatal.indexOf("process.exit(1)"));
    // A report that throws must not skip the lock release or the exit.
    expect(fatal).toMatch(/finally \{\s*releaseLock\(\);\s*process\.exit\(1\);/);
  });

  test("phases fill the night's own lists, so a crash keeps what was finished", () => {
    expect(src).toMatch(/planPhase\(feed\.tasks, night\.planned\)/);
    expect(src).toMatch(/buildPhase\(feed\.tasks, night\.built\)/);
    expect(src).toMatch(/execPhase\(allTasks, codeGroupId, night\.lifeDone\)/);
    expect(src).not.toMatch(/const outcomes = \[\]/);
  });

  test("an idle poll never counts as a night, a requested one does", () => {
    expect(src).toMatch(/if \(!isPoll\) isNight = true;/);
    expect(src).toMatch(/if \(!claim\.requested\) return;\r?\n\s*isNight = true;/);
  });
});
