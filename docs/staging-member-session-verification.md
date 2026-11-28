# Staging member-session verification (real signed-in session)

28 Nov 2026.

## Setup

- **App:** the local copy of the app connected to **staging**, `next start` on :3300. Its environment was built from the project's isolation helper (every `.env.local` value dead), with only staging's URL, anon key, worker secret and a local test cron value added. The final environment was checked against all 14 Production values and the Production host: no match.
- **Member:** a **dedicated synthetic member** created through staging's Auth admin API. Address `…@example.invalid`, created pre-confirmed so **no e-mail was sent**, random password in memory only. **Deleted at the end** (admin API returned 404 afterwards); its user-table rows cascade away.
- **Existing staging users:** two, not read or touched; only a count was taken.
- **Script:** `scratchpad/s1stg/member_session.mjs` (Playwright; prints no token, key, password or secret).

## Result: 32 / 32 passed

The first run passed 29/32. The three failures came from my test using `/pakistan-bond-yields` as a members-only page; Stage 2 made it public. The checks were moved to genuinely members-only pages and re-run with a fresh synthetic member.

| Area | Checks |
|---|---|
| Guest | a members-only page (`/download-datasets`) redirects to `/login`; the members-only datasets API answers 401; a public page answers 200 |
| Login | returns to the requested members-only page; session cookie set; the session JWT has `role=authenticated` and the synthetic user's id |
| Member pages and APIs | `/pakistan-bond-yields`, `/budget`, `/download-datasets`, `/decision-support-lab`, `/economic-calendar` all 200; datasets API 200 |
| Session persistence | survives a reload and a second tab |
| Roles on the wire | the browser's own REST calls (`GET user_preferences`, `GET user_economic_profile`) carry `role=authenticated`; no other browser REST call uses the member's role |
| Member data (with the real token, exactly as the browser client does) | upsert own `user_preferences` (insert 201, then update 200); read back exactly 1 own row; upsert own `user_economic_profile` 201; read own `calculation_snapshots` and `profile_history` 200 |
| Refused | a row for another user (403, row level security); `subscribers` 403; `internal_secrets` 400; `email_log` 403; delete on `economic_events` 403 |
| Logout | clears the session cookie; members-only pages redirect to `/login`; datasets API 401 |
| Invalid or expired session | a forged or expired session cookie is treated as a guest |

**Not tested:** waiting for a real token expiry, which takes 1 h by default. An expired session was simulated with a forged, expired cookie.

## 0058 prerequisites

The member flows above use only:
- `SELECT/INSERT/UPDATE` on `user_preferences` and `user_economic_profile`;
- `SELECT` on `calculation_snapshots` and `profile_history` (`INSERT` is used by the app's save action).

These are exactly the privileges 0058 keeps. See `docs/table-privilege-hardening-final-review.md` for the transactional dry run of 0058 with these flows.
