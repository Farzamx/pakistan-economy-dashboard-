import { describe, expect, it } from "vitest";

import { SourceFetchError, classifySourceError, isRetryableSourceError, kindForHttpStatus } from "./sourceFetchError";

describe("source failure classification", () => {
  it("maps HTTP statuses", () => {
    expect(kindForHttpStatus(429)).toBe("rate-limited");
    expect(kindForHttpStatus(503)).toBe("source-unavailable");
    expect(kindForHttpStatus(500)).toBe("source-unavailable");
    expect(kindForHttpStatus(408)).toBe("source-unavailable");
    expect(kindForHttpStatus(404)).toBe("invalid-response");
    expect(kindForHttpStatus(403)).toBe("invalid-response");
  });

  it("classifies thrown errors", () => {
    expect(classifySourceError(Object.assign(new Error("aborted"), { name: "TimeoutError" }))).toBe("timeout");
    expect(classifySourceError(new TypeError("fetch failed"))).toBe("network");
    expect(classifySourceError(new Error("getaddrinfo ENOTFOUND www.sbp.org.pk"))).toBe("network");
    expect(classifySourceError(new SourceFetchError("rate-limited", "429", 429))).toBe("rate-limited");
    expect(classifySourceError(new Error("invalid observation: value must be a finite number"))).toBe("invalid-response");
  });

  it("retries only transient kinds", () => {
    expect(isRetryableSourceError(new SourceFetchError("source-unavailable", "503", 503))).toBe(true);
    expect(isRetryableSourceError(new SourceFetchError("invalid-response", "not xlsx"))).toBe(false);
  });
});
