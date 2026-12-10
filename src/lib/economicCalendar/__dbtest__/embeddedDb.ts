// Throw-away local PostgreSQL 17 for calendar database tests (embedded-postgres: a real server binary, not an emulator).
// It listens on 127.0.0.1 only, uses a fresh temporary data directory that is deleted on stop, and is loaded with a
// schema-only fixture (calendarSchema.sql) plus synthetic series that mirror the public calendar configuration.
// Nothing here reads .env files or connects anywhere but the local server it started.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

const HERE = import.meta.dirname;
const REPO = path.resolve(HERE, "..", "..", "..", "..");
export const MIGRATION_0063 = path.join(REPO, "supabase", "proposed", "0063_release_calendar_guard_v2.sql");
export const ROLLBACK_0063 = path.join(REPO, "supabase", "proposed", "0063_release_calendar_guard_v2_rollback.sql");
/** Synthetic worker secret for the throw-away database. Not a real credential. */
export const TEST_SECRET = "local-test-worker-secret";

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => (typeof addr === "object" && addr ? resolve(addr.port) : reject(new Error("no port"))));
    });
  });
}

export interface LocalDb {
  port: number;
  client(): Promise<pg.Client>;
  query: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;
  /** Moves the database's notion of "today" (used by the stale / future observation checks). */
  setToday(d: string): Promise<void>;
  /** Runs a SQL file (e.g. the 0063 migration or its rollback) with the test clock substituted. */
  applySql(file: string): Promise<void>;
  stop(): Promise<void>;
}

/** Replaces `current_date` with the settable test clock; fails if the SQL has no clock reference to replace. */
export function withTestClock(sql: string): string {
  const out = sql.replace(/\bcurrent_date\b/gi, "public._test_today()");
  if (out === sql && /sync_event_actual\b/.test(sql) && /create (or replace )?function public\.sync_event_actual/i.test(sql)) {
    throw new Error("withTestClock: expected current_date in a sync_event_actual definition");
  }
  return out;
}

/** Monthly "{month}" series and two non-monthly controls, as configured in the public calendar (title template, lag). */
export const SERIES = [
  { slug: "cpi-inflation-release", prefix: "cpi", template: "CPI Inflation Release ({month})", lag: 1, type: "monthly_lag", category: "Inflation" },
  { slug: "core-inflation-release", prefix: "core-inflation", template: "Core Inflation Release ({month})", lag: 1, type: "monthly_lag", category: "Inflation" },
  { slug: "exports-release", prefix: "exports-release", template: "Exports Release ({month})", lag: 15, type: "monthly_lag", category: "External Sector" },
  { slug: "imports-release", prefix: "imports-release", template: "Imports Release ({month})", lag: 15, type: "monthly_lag", category: "External Sector" },
  { slug: "trade-balance", prefix: "trade-balance", template: "Trade Balance ({month})", lag: 15, type: "monthly_lag", category: "External Sector" },
  { slug: "large-scale-manufacturing-lsm-growth", prefix: "lsm", template: "Large Scale Manufacturing (LSM) Growth ({month})", lag: 45, type: "monthly_lag", category: "Real Economy" },
  { slug: "current-account-balance", prefix: "current-account", template: "Current Account Balance ({month})", lag: 16, type: "monthly_lag", category: "External Sector" },
  { slug: "worker-remittances", prefix: "remittances", template: "Worker Remittances ({month})", lag: 9, type: "monthly_lag", category: "External Sector" },
  { slug: "sbp-foreign-exchange-reserves", prefix: "fx-reserves", template: "SBP Foreign Exchange Reserves (Weekly)", lag: null, type: "weekly", category: "External Sector" },
  { slug: "spi-weekly-inflation-release", prefix: "spi", template: "SPI Weekly Inflation Release", lag: null, type: "weekly", category: "Inflation" },
] as const;
export const MONTHLY_SLUGS = SERIES.filter((s) => s.type === "monthly_lag").map((s) => s.slug);

export async function startLocalDb(opts: { apply0063?: boolean; today?: string } = {}): Promise<LocalDb> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "peic-caldb-"));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: "local-only",
    port,
    persistent: true, // the library's own cleanup races Windows file locks; stop() below removes the directory with retries
    onLog: () => {},
    onError: () => {},
  });
  await server.initialise();
  await server.start();

  const connect = async () => {
    const c = new pg.Client({ host: "127.0.0.1", port, user: "postgres", password: "local-only", database: "postgres" });
    await c.connect();
    return c;
  };
  const admin = await connect();
  // Deterministic clock: the only edit made to the SQL under test is that `current_date` reads a settable test clock.
  await admin.query(`create table public._test_clock (today date not null);
    insert into public._test_clock values ($$${opts.today ?? "2026-12-20"}$$::date);
    create function public._test_today() returns date language sql stable as 'select today from public._test_clock';`);
  await admin.query(withTestClock(fs.readFileSync(path.join(HERE, "calendarSchema.sql"), "utf8")));
  await admin.query("insert into public.internal_secrets(key, value) values ('notification_worker', $1)", [TEST_SECRET]);
  for (const s of SERIES) {
    await admin.query(
      `insert into public.economic_event_series
         (slug, title, category, default_importance, cadence, source_name, automation_tier, reliability_score,
          recurrence_type, recurrence_lag_days, default_event_time, event_slug_prefix, event_title_template)
       values ($1, $2, $3, 'Medium', $4, 'Synthetic', 'automated', 4, $5, $6, '12:00', $7, $8)`,
      [s.slug, s.template.replace(" ({month})", ""), s.category, s.type === "weekly" ? "weekly" : "monthly", s.type, s.lag, s.prefix, s.template],
    );
  }
  if (opts.apply0063) await admin.query(withTestClock(fs.readFileSync(MIGRATION_0063, "utf8")));

  return {
    port,
    client: connect,
    query: (sql, params) => admin.query(sql, params as unknown[]),
    setToday: async (d: string) => {
      await admin.query("update public._test_clock set today = $1::date", [d]);
    },
    applySql: async (file: string) => {
      await admin.query(withTestClock(fs.readFileSync(file, "utf8")));
    },
    async stop() {
      await admin.end().catch(() => {});
      await server.stop();
      // Windows can hold the data files for a moment after the server exits; retry, and never fail a test over a temp dir.
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
      } catch {
        /* left in the OS temp directory; contains only synthetic test data */
      }
    },
  };
}

/** Insert a scheduled event (the way generate_next_occurrence / create_missing_scheduled_event would). */
export async function insertEvent(
  db: LocalDb,
  e: { series: string; date: string; ref?: string | null; status?: string; title?: string; actual?: string | null; obs?: string | null; slug?: string },
): Promise<string> {
  const s = SERIES.find((x) => x.slug === e.series)!;
  const r = await db.query(
    `insert into public.economic_events (series_id, slug, title, event_date, status, importance, reference_period, actual_value, observation_date)
     select id, $2, $3, $4::date, $5, 'Medium', $6::date, $7, $8::date from public.economic_event_series where slug = $1
     returning id`,
    [e.series, e.slug ?? `${s.prefix}-${e.date}${e.status && e.status !== "scheduled" ? "-" + e.status : ""}`, e.title ?? s.template, e.date, e.status ?? "scheduled", e.ref ?? null, e.actual ?? null, e.obs ?? null],
  );
  return r.rows[0].id as string;
}
