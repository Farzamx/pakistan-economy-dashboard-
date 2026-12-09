// Shared harness for DB tests that drive the nine REAL release call sites against a throw-away local PostgreSQL
// (embeddedDb.ts). Only the edges are replaced:
//   * supabase-js -> makeFakeSupabase(): the query shapes the callers use, executed as parameterised SQL; RPCs go to a
//     dedicated pg session (so a test can set lock_timeout / statement_timeout on it) through an optional fault hook;
//   * data sources -> the SOURCE state below (SBP EasyData, SBP history, SPI, PBS WordPress posts / PDF text / Excel,
//     SBP Forex_Arch.xlsx), served by sourceFetch(); any other network call throws.
// Nothing here reads .env files or reaches the network.

import * as XLSX from "xlsx";
import type pg from "pg";

export interface Queryable {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
}

export type RpcResult = { data: unknown; error: null | { code?: string; message: string; details?: string; hint?: string }; status?: number };
/** Runs before each RPC. Return { args } to change the arguments, { result } to answer without the database, or nothing. */
export type RpcHook = (fn: string, args: Record<string, unknown>) => Promise<void | { args?: Record<string, unknown>; result?: RpcResult }>;

export interface HarnessState {
  db: Queryable | null;
  /** Session the RPCs run on (defaults to db). */
  rpc: Queryable | null;
  hook: RpcHook | null;
  calls: string[];
}

export function makeFakeSupabase(h: HarnessState) {
  const db = () => {
    if (!h.db) throw new Error("no local db");
    return h.db;
  };
  class Q implements PromiseLike<{ data: unknown; error: null | { message: string } }> {
    private where: string[] = [];
    private params: unknown[] = [];
    private orderBy = "";
    private lim = "";
    private cols: string[] = [];
    constructor(private table: string) {}
    select(cols: string) {
      if (this.table !== "economic_events") throw new Error(`fake supabase: unexpected table ${this.table}`);
      this.cols = cols.split(",").map((c) => c.trim()).filter((c) => c && !c.startsWith("economic_event_series"));
      return this;
    }
    private add(col: string, op: string, v: unknown) {
      this.params.push(v);
      const c = col === "economic_event_series.slug" ? "s.slug" : `e.${col.replace(/[^a-z_]/g, "")}`;
      this.where.push(`${c} ${op} $${this.params.length}`);
      return this;
    }
    eq(c: string, v: unknown) { return this.add(c, "=", v); }
    gte(c: string, v: unknown) { return this.add(c, ">=", v); }
    lte(c: string, v: unknown) { return this.add(c, "<=", v); }
    gt(c: string, v: unknown) { return this.add(c, ">", v); }
    order(c: string, o: { ascending: boolean }) { this.orderBy = ` order by e.${c.replace(/[^a-z_]/g, "")} ${o.ascending ? "asc" : "desc"}`; return this; }
    limit(n: number) { this.lim = ` limit ${Number(n)}`; return this; }
    then<R1, R2>(ok?: ((v: { data: unknown; error: null | { message: string } }) => R1 | PromiseLike<R1>) | null, ko?: ((e: unknown) => R2 | PromiseLike<R2>) | null) {
      const cols = this.cols.length ? this.cols : ["event_date"];
      const sel = cols.map((c) => `e.${c.replace(/[^a-z_]/g, "")}::text as ${c.replace(/[^a-z_]/g, "")}`).join(", ");
      const sql = `select ${sel}, json_build_object('slug', s.slug) as economic_event_series
                     from public.economic_events e join public.economic_event_series s on s.id = e.series_id
                    ${this.where.length ? "where " + this.where.join(" and ") : ""}${this.orderBy}${this.lim}`;
      return db().query(sql, this.params).then((r) => ({ data: r.rows, error: null }), (e: Error) => ({ data: null, error: { message: e.message } })).then(ok, ko);
    }
  }
  return {
    from: (t: string) => new Q(t),
    async rpc(fn: string, args0: Record<string, unknown>): Promise<RpcResult> {
      if (!/^[a-z_]+$/.test(fn)) throw new Error("bad fn");
      h.calls.push(fn);
      let args = args0;
      if (h.hook) {
        const r = await h.hook(fn, args);
        if (r?.result) return r.result;
        if (r?.args) args = r.args;
      }
      const keys = Object.keys(args);
      const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
      try {
        const r = await (h.rpc ?? db()).query(sql, keys.map((k) => args[k]));
        return { data: r.rows[0].r, error: null, status: 200 };
      } catch (e) {
        // the shape PostgREST / supabase-js gives a database error: SQLSTATE in `code`, first line in `message`
        const err = e as { code?: string; message: string };
        return { data: null, error: { code: err.code, message: err.message }, status: 400 };
      }
    },
  };
}

// ── synthetic sources ───────────────────────────────────────────────────────────────────────────────────────────
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const label = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
export const monthEnd = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
export const ymAdd = (ym: string, n: number) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
export const excelSerial = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000);

export interface SourceState {
  /** getSbpIndicator(key) answers; a missing key answers as fallback data. */
  sbp: Record<string, unknown>;
  /** getSbpIndicatorHistory() answer (LSM EasyData). */
  sbpHist: unknown;
  /** getSpiHistoryFresh() answer. */
  spi: unknown;
  cpiTitle: string;
  cpiText: string;
  tradeTitle: string;
  tradeXlsx: ArrayBuffer | null;
  lsmTitle: string;
  lsmContent: string;
  fxXlsx: ArrayBuffer | null;
}

export function emptySources(s: SourceState) {
  s.sbp = {};
  s.sbpHist = null;
  s.spi = null;
  s.cpiTitle = s.cpiText = s.tradeTitle = s.lsmTitle = s.lsmContent = "";
  s.tradeXlsx = s.fxXlsx = null;
}

function xlsxBuf(aoa: (string | number | null)[][], sheet: string): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheet);
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

/** Make each source report the given observation month (ym) / week. Values are synthetic. */
export const SRC = {
  easyData(s: SourceState, key: "remittances" | "currentAccount" | "cpiInflation" | "coreInflation", ym: string, value = "3.43") {
    s.sbp[key] = { meta: { source: "SBP EasyData", observationDate: monthEnd(ym) }, kpi: { value } };
  },
  trade(s: SourceState, ym: string, exportsM = 2690, importsM = 5475) {
    s.tradeTitle = `Advance releases on Foreign Trade Statistics ${label(ym)}`;
    s.tradeXlsx = xlsxBuf([
      ["Pakistan Bureau of Statistics"], ["Series", "Current Month (R)", null, "Prior Month"], [null, "Rs.", "$", "Rs.", "$"],
      ["Exports", 750000, exportsM, 740000, 2600], ["Imports", 1520000, importsM, 1500000, 5300], ["Balance of Trade (Trade Deficit)", -770000, exportsM - importsM, -760000, -2700],
    ], "Summary");
  },
  cpiPbs(s: SourceState, ym: string) {
    s.cpiTitle = `Monthly Inflation Report ${label(ym)}`;
    s.cpiText = `Monthly Inflation Report ${label(ym)}. CPI inflation General increased to 4.5% year-on-year in ${label(ym)}. Core inflation (NFNE Urban) was 7.1% year-on-year.`;
  },
  lsmEasy(s: SourceState, ym: string) {
    const points = Array.from({ length: 14 }, (_, i) => ({ date: monthEnd(ymAdd(ym, i - 13)), value: 100 + i }));
    s.sbpHist = { meta: { sourceStatus: "live", observationDate: monthEnd(ym) }, points };
  },
  lsmPbs(s: SourceState, ym: string) {
    s.lsmTitle = `Large Scale Manufacturing Industries (LSMI) ${label(ym)}`;
    s.lsmContent = `<p>LSMI output increased by 3.2% for ${MONTHS[Number(ym.slice(5, 7)) - 1]}, ${ym.slice(0, 4)} when compared with the same month last year.</p>`;
  },
  spi(s: SourceState, weeks: string[]) {
    s.spi = { points: weeks.map((d, i) => ({ date: d, wowPct: i % 2 ? -0.12 : 0.21 })) };
  },
  fx(s: SourceState, weeks: string[]) {
    s.fxXlsx = xlsxBuf([
      ["Pakistan's Foreign Exchange Reserves", null, null, null], ["END PERIOD", "NET RESERVES WITH SBP", "NET RESERVES WITH BANKS", "TOTAL LIQUID FX RESERVES"],
      ...weeks.map((d, i) => [excelSerial(d), 14500 + 10 * i, 5100, 19600 + 10 * i]),
    ], "Week-end");
  },
};

/** fetch replacement: answers the PBS WordPress API, the PBS report files and Forex_Arch.xlsx from SOURCE; throws otherwise. */
export function sourceFetch(s: SourceState, forexArchUrl: string): typeof fetch {
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
  return (async (input: RequestInfo | URL) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (u.startsWith("https://www.pbs.gov.pk/wp-json/wp/v2/posts")) {
      const q = new URL(u).searchParams.get("search") ?? "";
      if (/Monthly Inflation Report/.test(q) && s.cpiTitle) return json([{ title: { rendered: s.cpiTitle }, content: { rendered: '<a href="https://harness.invalid/cpi-report.pdf">PDF</a>' }, date: "2026-12-01T10:00:00" }]);
      if (/Foreign Trade/.test(q) && s.tradeTitle) return json([{ title: { rendered: s.tradeTitle }, content: { rendered: '<a href="https://harness.invalid/Revised_Summary.xlsx">xlsx</a>' }, date: "2026-12-05T10:00:00" }]);
      if (/Large Scale Manufacturing/.test(q) && s.lsmTitle) return json([{ title: { rendered: s.lsmTitle }, content: { rendered: s.lsmContent }, date: "2026-12-05T10:00:00" }]);
      return json([]);
    }
    if (u === "https://harness.invalid/cpi-report.pdf") return new Response(new Uint8Array([37, 80, 68, 70]));
    if (u === "https://harness.invalid/Revised_Summary.xlsx" && s.tradeXlsx) return new Response(s.tradeXlsx);
    if (u === forexArchUrl && s.fxXlsx) return new Response(s.fxXlsx);
    if (u.endsWith("/CPI.xml")) return new Response("not found", { status: 404 });
    throw new Error(`harness blocked network call: ${u}`);
  }) as typeof fetch;
}

/** A session-level hold on the per-series release lock (the key 0063 v2 uses), from a separate connection. */
export async function holdSeriesLock(holder: pg.Client, db: Queryable, seriesSlugs: string[]): Promise<() => Promise<void>> {
  for (const slug of seriesSlugs) {
    const id = (await db.query("select id::text from public.economic_event_series where slug = $1", [slug])).rows[0].id;
    await holder.query("select pg_advisory_lock(hashtext('public.sync_event_actual'), hashtext($1))", [id]);
  }
  return async () => {
    await holder.query("select pg_advisory_unlock_all()");
  };
}
