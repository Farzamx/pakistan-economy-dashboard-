// One SBP EasyData /meta request through the existing curl transport (src/lib/data/sbpTransport.ts): the same TLS stack
// and User-Agent the ingestion already uses, and the same credential handling — the keyed URL only ever goes into curl's
// private config file, never into argv, logs or errors. Returns status + raw body; classification is sbpMeta.ts's job.

import { sbpTransportGet } from "@/lib/data/sbpTransport";

const SBP_SERIES_BASE = "https://easydata.sbp.org.pk/api/v1/series";
const META_TIMEOUT_MS = 15_000;

export async function fetchSbpMetaRaw(seriesKey: string): Promise<{ status: number; body: string }> {
  const apiKey = process.env.SBP_EASYDATA_API_KEY;
  if (!apiKey) throw new Error("SBP_EASYDATA_API_KEY is not set");
  return sbpTransportGet(`${SBP_SERIES_BASE}/${encodeURIComponent(seriesKey)}/meta?api_key=${encodeURIComponent(apiKey)}&format=json`, META_TIMEOUT_MS);
}
