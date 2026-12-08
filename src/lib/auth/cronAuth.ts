// Authorization for the scheduled-job and machine endpoints (/api/cron/*, /api/admin/*, /api/revalidate-fx).
//
// The rule is unchanged from the inline checks it replaces: the request must carry exactly `Authorization: Bearer <CRON_SECRET>` (what Vercel Cron and
// the external schedulers send), and with no CRON_SECRET configured every request is refused. Only the comparison changes: both sides are reduced
// to a fixed-length SHA-256 digest and compared with crypto.timingSafeEqual, so neither the time taken nor an early exit reveals how much of a guess
// was right, or the secret's length. Nothing about the secret or the supplied header is logged or returned.

import { createHash, timingSafeEqual } from "node:crypto";

/** Longer headers are refused outright (a real one is "Bearer " + the secret); this also bounds the hashing work per request. */
const MAX_AUTHORIZATION_LENGTH = 4096;

const digest = (value: string): Buffer => createHash("sha256").update(value, "utf8").digest();

/** True only when `authorization` is exactly `Bearer <secret>` and a non-empty secret is configured. */
export function matchesCronSecret(authorization: string | null | undefined, secret: string | null | undefined): boolean {
  if (typeof secret !== "string" || secret.length === 0) return false;
  if (typeof authorization !== "string" || authorization.length === 0 || authorization.length > MAX_AUTHORIZATION_LENGTH) return false;
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}

/** The check every scheduled-job / machine route runs first. Reads CRON_SECRET at request time. */
export function isAuthorizedCronRequest(request: Request): boolean {
  return matchesCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET);
}
