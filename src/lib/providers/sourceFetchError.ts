// Phase 5 (operational reliability): one vocabulary for WHY a source fetch failed, so callers can tell a source that is
// temporarily unreachable (retry, then report "source unavailable") from a response that is wrong (never retry, report a
// failure). Pure; no network access.
//
//   timeout             the request exceeded its time limit                         retryable
//   network             DNS / connection / TLS error before any HTTP status         retryable
//   rate-limited        HTTP 429                                                     retryable
//   source-unavailable  HTTP 5xx (and 408)                                           retryable
//   invalid-response    any other HTTP status, a non-file body, an unparsable or     NOT retryable — a retry would get the
//                       implausible payload, a future-dated observation              same wrong answer

export type SourceFailureKind = "timeout" | "network" | "rate-limited" | "source-unavailable" | "invalid-response";

export class SourceFetchError extends Error {
  readonly kind: SourceFailureKind;
  readonly httpStatus: number | null;
  constructor(kind: SourceFailureKind, message: string, httpStatus: number | null = null) {
    super(message);
    this.name = "SourceFetchError";
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
}

/** The failure kind for an HTTP status that is not 2xx. */
export function kindForHttpStatus(status: number): SourceFailureKind {
  if (status === 429) return "rate-limited";
  if (status >= 500 || status === 408) return "source-unavailable";
  return "invalid-response";
}

/** Classifies anything a fetch can throw. A SourceFetchError keeps its own kind; AbortSignal.timeout() raises TimeoutError. */
export function classifySourceError(err: unknown): SourceFailureKind {
  if (err instanceof SourceFetchError) return err.kind;
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err);
  if (name === "TimeoutError" || name === "AbortError" || /timed? ?out|ETIMEDOUT|UND_ERR_.*TIMEOUT/i.test(message)) return "timeout";
  if (/fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket|network|TLS|certificate/i.test(message)) return "network";
  return "invalid-response";
}

/** True for the transient kinds a bounded retry can fix. */
export function isRetryableSourceError(err: unknown): boolean {
  return classifySourceError(err) !== "invalid-response";
}

/** True when the source could not be reached (or refused for now) — distinct from the source answering wrongly. */
export function isSourceUnavailable(kind: SourceFailureKind): boolean {
  return kind !== "invalid-response";
}
