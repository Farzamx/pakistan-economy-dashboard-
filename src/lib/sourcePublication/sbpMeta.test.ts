import { describe, it, expect } from "vitest";
import { classifySbpMetaResponse, classifyTransportFailure, parseSbpMetaDate } from "@/lib/sourcePublication/sbpMeta";

// Shape copied from a real SBP /meta response (2026-12-12, CPI series), trimmed to the fields that matter.
const meta = (upto: string, refresh = "07-Dec-2026", extraRows: string[][] = []) =>
  JSON.stringify({
    columns: ["Series Key", "Series Name", "Available From", "Available Upto", "Last Refresh Date"],
    rows: [["TS_GP_PT_CPI_M.P00011516", "CPI National YoY", "31-Jul-2016", upto, refresh], ...extraRows],
  });
const TODAY = "2026-12-12";

describe("parseSbpMetaDate", () => {
  it("parses SBP's DD-Mon-YYYY", () => {
    expect(parseSbpMetaDate("30-Nov-2026")).toBe("2026-11-30");
    expect(parseSbpMetaDate("4-Dec-2026")).toBe("2026-12-04");
  });
  it("never guesses: other formats and impossible dates are null", () => {
    for (const bad of ["2026-11-30", "Nov 2026", "31-Feb-2026", "30-Foo-2026", "", undefined, null]) expect(parseSbpMetaDate(bad)).toBeNull();
  });
});

describe("classifySbpMetaResponse", () => {
  it("case 1 — a published period: ok with the period and SBP's refresh date", () => {
    expect(classifySbpMetaResponse(200, meta("30-Nov-2026"), TODAY)).toEqual({ outcome: "ok", publishedPeriod: "2026-11-30", sourceRefreshedOn: "2026-12-07", error: null, stopRequests: false });
  });

  it("case 6 — source unavailable: 5xx is source-unavailable; 403/429 also tell the runner to stop asking", () => {
    expect(classifySbpMetaResponse(503, "", TODAY)).toMatchObject({ outcome: "source-unavailable", stopRequests: false, publishedPeriod: null });
    expect(classifySbpMetaResponse(403, "<html>", TODAY)).toMatchObject({ outcome: "source-unavailable", stopRequests: true });
    expect(classifySbpMetaResponse(429, "", TODAY)).toMatchObject({ outcome: "source-unavailable", stopRequests: true });
  });

  it("case 11 — invalid credentials: 401 is credentials-rejected, never a publication", () => {
    expect(classifySbpMetaResponse(401, "{}", TODAY)).toMatchObject({ outcome: "credentials-rejected", publishedPeriod: null });
  });

  it("case 12 — unavailable or ambiguous metadata is reported as such, never as a publication", () => {
    expect(classifySbpMetaResponse(200, "not json", TODAY).outcome).toBe("metadata-unavailable");
    expect(classifySbpMetaResponse(200, JSON.stringify({ columns: ["Series Key"], rows: [["x"]] }), TODAY).outcome).toBe("metadata-unavailable");
    expect(classifySbpMetaResponse(200, JSON.stringify({ columns: ["Available Upto"], rows: [] }), TODAY).outcome).toBe("metadata-unavailable");
    expect(classifySbpMetaResponse(200, meta("November 2026"), TODAY).outcome).toBe("metadata-unavailable");
    const twoDates = meta("30-Nov-2026", "07-Dec-2026", [["TS_GP_PT_CPI_M.P00011516", "dup", "31-Jul-2016", "31-Oct-2026", "07-Dec-2026"]]);
    expect(classifySbpMetaResponse(200, twoDates, TODAY).outcome).toBe("metadata-ambiguous");
    expect(classifySbpMetaResponse(200, meta("31-Dec-2026"), TODAY)).toMatchObject({ outcome: "metadata-ambiguous", publishedPeriod: null });
  });

  it("a missing refresh date does not invalidate the published period", () => {
    const body = JSON.stringify({ columns: ["Available Upto"], rows: [["30-Nov-2026"]] });
    expect(classifySbpMetaResponse(200, body, TODAY)).toMatchObject({ outcome: "ok", publishedPeriod: "2026-11-30", sourceRefreshedOn: null });
  });
});

describe("classifyTransportFailure", () => {
  it("maps transport kinds to source-unavailable with a credential-free reason", () => {
    expect(classifyTransportFailure({ kind: "timeout" })).toMatchObject({ outcome: "source-unavailable", error: "request timed out" });
    expect(classifyTransportFailure({ kind: "no-response" }).error).toContain("connection or TLS");
    expect(classifyTransportFailure(new Error("curl failed https://easydata.sbp.org.pk/api?api_key=SECRET")).error).toBe("transport failure");
  });
});
