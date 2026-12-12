// Phase 6: the Task Scheduler template for the SBP targeted publication check, tested as DATA (never registered or started).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assertWellFormed, expandRuns, parseTaskXml } from "@/lib/testUtils/taskScheduleModel";
import { RUN_TIMEOUT_MS } from "../../../scripts/ingestSbp";

const ROOT = join(__dirname, "..", "..", "..");
const xml = readFileSync(join(ROOT, "ops", "scheduled-tasks", "peic-sbp-publication-check.xml"), "utf-8");
const task = parseTaskXml(xml);

describe("peic-sbp-publication-check.xml", () => {
  it("is well-formed (no '--' in the comment) and keeps the project's task settings, with a 30-minute limit", () => {
    expect(() => assertWellFormed(xml)).not.toThrow();
    expect(task.settings).toMatchObject({ ExecutionTimeLimit: "PT30M", MultipleInstancesPolicy: "IgnoreNew", StartWhenAvailable: "true", WakeToRun: "true" });
    expect(task.hasRestartOnFailure).toBe(false);
    expect(task.hasRepetition).toBe(false);
    expect(RUN_TIMEOUT_MS).toBeLessThan(30 * 60 * 1000); // the script stops itself before the scheduler would kill it
  });

  it("runs the runner in targeted mode from a rendered checkout", () => {
    expect(task.exec.args).toMatch(/scripts\\ingestSbp\.ts" --targeted$/);
    expect(task.exec.command).toBe("{{NODE_EXE}}");
    expect(task.exec.workingDirectory).toBe("{{REPO_DIR}}");
  });

  it("is a TEMPLATE: no host, no path, no credential", () => {
    expect(xml).not.toMatch(/supabase\.co|C:\\|F:\\|eyJ|api_key=|@\w+\.\w+/i);
  });

  it("fires four times every day, never closer than 4 h apart (a budget of a few SBP requests per run)", () => {
    const runs = expandRuns(task.triggers, new Date("2026-12-14T00:00:00Z"), new Date("2026-12-21T00:00:00Z"));
    expect(runs.length).toBe(28);
    for (let i = 1; i < runs.length; i++) expect(runs[i].getTime() - runs[i - 1].getTime()).toBeGreaterThanOrEqual(4 * 3_600_000);
  });
});
