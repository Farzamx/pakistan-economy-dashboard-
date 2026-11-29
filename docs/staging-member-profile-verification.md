# Staging: signed-in member profile after the stock-market removal

## Result: **PASS: MEMBER PROFILE VERIFIED** (with one copy defect found and fixed)

**Profile handling is correct.** It was tested through a real signed-in session on staging:
- reading a legacy profile never rewrote it;
- an explicit save in the UI removed `psx` and `equities` from storage and changed nothing else;
- the calculations stayed valid;
- ownership isolation held;
- the synthetic account and all its data are gone.

**One defect found and fixed locally.** The test found the explorer's description, in all three languages, still saying "cash, gold, **equities** …". The copy is fixed (§13). The fix is not yet deployed anywhere and is not committed.

## 1. When (UTC, 29 Nov 2026)

| Event | Time |
|---|---|
| Staging identity and baseline (read-only) | 11:45:37 |
| Run 1 (aborted after seeding; cleaned up) | 11:47:57 to 11:48 |
| Run 2 (complete) | 11:49:22 to 11:50:55 |
| Cleanup verification | 11:52 |
| Copy fix, rebuild, tests | 11:55 to 12:15 |

## 2. Staging identity

- **Every database command:** the banner names `peic_staging (gtqxrqgwrmcvamhkbpvi)`, through the staging-only wrapper. The wrapper hard-codes the ref and refuses any file naming the Production ref.
- **Staging markers:** PostgreSQL **17.11** (Production is 17.6); migration history present (56 rows; Production has none); the 0059 writer body `ef08e219…` present (not on Production).
- **App under test:** a local copy of this branch connected to staging (`stg_app.mts`). Its final environment was checked against all 14 Production values and the Production host before it started (target `gtqxrqgwrmcvamhkbpvi.supabase.co`).
- **Browser routing:** in the session, the browser was routed only to the app and staging Supabase. Observed Supabase hosts: **only** `gtqxrqgwrmcvamhkbpvi.supabase.co`.
- **Not used:** Production was not contacted by this test.

## 3. Repository

- **Branch / HEAD:** `feat/seo-growth-engine` at `39b808e`.
- **Other refs:** `main` `83b5d50`; remote branch `a1fa370`; 3 stashes intact.
- **Before the test:** the working tree held only the two uncommitted Production step reports.
- **App code under test:** identical to HEAD (the build copy's `src/` was compared).

## 4. Implementation reviewed

| Question | Finding |
|---|---|
| Where allocations live | `user_economic_profile.investment_allocation` (jsonb). One row per member, `user_id` unique, `on delete cascade` from `auth.users`. |
| How `psx`/`equities` are removed on read | `withoutRemovedAssets()` in the Supabase row mapper (`fromRow`) and in the local-cache reader. Both return a filtered copy. |
| Is reading non-mutating? | Yes, in code. `syncFromSupabase` fetches the row and only writes the **browser's local cache**. Writes happen only through `setEconomicProfile()`, called by user actions (for example, moving a slider). |
| How a save persists the cleaned allocation | `setInvestmentAllocationValue` spreads the already-filtered allocation and queues a debounced (600 ms) upsert of the whole `investment_allocation`, so the stored value loses the removed keys. On the first save of the UTC day, the app also inserts one `profile_history` snapshot. |
| Scoping and protection | Upserts send `user_id` and use `on_conflict=user_id`. Row level security on `user_economic_profile` and `profile_history` is `auth.uid() = user_id` for select, insert, update and delete. Profiles have **no app API route**; the browser talks to Supabase directly under those policies. The Lab pages are members-only (default policy). |

## 5. Temporary account

**Synthetic member:**
- `profile-verify-<random>@example.invalid` (a reserved domain that cannot receive mail);
- created **pre-confirmed** through the staging admin API, so **no e-mail was sent**;
- random password held in memory only;
- `user_metadata.synthetic_test_account` set;
- no existing staging member was used or read.

**Two accounts were created in sequence.** Run 1 aborted right after seeding, because of my test script: the staging service role has no privileges on these tables (0054), so its reads were refused. Its account was deleted at once. Run 2 used the member's **own** token for every read, which row level security limits to its own rows.

**Both accounts are deleted (§14).** Their ids are kept only in the private evidence.

## 6. Synthetic legacy profile (written by the member through RLS)

**Created through the member's own token,** under row level security: `POST /rest/v1/user_economic_profile` → **201**.

**Fields:**
- city Karachi, province sindh;
- filer, salaried;
- monthly income 250,000; household 4; spending 180,000;
- savings 1,500,000; investments 1,000,000;
- risk tolerance moderate;
- completion timestamp set;
- **investment_allocation `{cash: 20, gold: 15, govtSecurities: 25, foreignCurrency: 10, equities: 20, psx: 10}`**.

All values are synthetic.

## 7. Before reading (stored)

- `psx` 10 and `equities` 20 are present in the stored row.
- **Fingerprint:** SHA-256 of the full row, canonical JSON: `8a972b26015555cb…`.
- `updated_at`: 11:49:35.030.
- **Member rows:** profile 1, history 0, snapshots 0, preferences 0.

## 8. After reading (stored): unchanged

**Signed in through the normal `/login` form.** The redirect returned to the requested explorer page. As a guest, the same page redirects to `/login`.

**Pages opened (each 200 for the member, at least 5 s per page):**
- Asset Allocation Explorer;
- Investment Scenario Simulator;
- Portfolio Purchasing Power;
- Asset Comparison Lab;
- the Lab hub.

| Check | Result |
|---|---|
| Explorer loads the saved weights without the removed assets | sliders `cash 20, gold 15, govtSecurities 25, foreignCurrency 10`; no equities or PSX slider |
| Filtered total shown | **70%** (the removed 30% is not counted) |
| No PSX / KSE / ETF / stock asset rendered | yes. **Except** the explorer description on the explorer page and the hub, which still said "equities". That is a copy defect (§13); no equities asset existed. |
| Figures | no NaN or Infinity on any page; 0 page errors |
| **Writes during reading** | **0** POST/PATCH/PUT/DELETE to any member table |
| **Stored row after reading** | **fingerprint `8a972b26015555cb…` (identical)**; `updated_at` identical; `psx` 10 and `equities` 20 still stored; member row counts identical |

## 9. After an explicit save

- **The change:** in the explorer, the Cash slider was focused and moved up 10 steps with the keyboard (a real UI interaction).
- **The request:** the app's own debounced save sent `POST /rest/v1/user_economic_profile` (upsert), **HTTP 200**.
  - **Payload keys:** `user_id` (this member) and `investment_allocation`.
  - **Allocation sent:** `{cash: 30, gold: 15, govtSecurities: 25, foreignCurrency: 10}`, with no removed key.
- **Stored afterwards:**
  - **`investment_allocation` = `{cash: 30, gold: 15, govtSecurities: 25, foreignCurrency: 10}`**: the change persisted, and `psx` and `equities` are gone.
  - Fingerprint `3a692463…`; `updated_at` 11:50:19.85.
- **Other fields unchanged:** city, province, filer status, income type, income, household, spending, savings, investments, risk tolerance, completion time, household allocation, goals, id, user id, created time.
- **Side effect (expected):** one `profile_history` row for this member, the app's once-a-day history snapshot.
- **On reload:** the explorer shows Cash 30% and a total of **80%** (amber, since it is not 100); no removed slider.
- **Other members:** unaffected (§14 fingerprints).

## 10. Allocation calculations

| Check | Result |
|---|---|
| Removed assets in any calculation | none (no row, slider, default or preset; source and bundle checks) |
| Weights below 100% (70% read, 80% after save) | handled: portfolio return, diversification and volatility divide by the total weight (`calculatePortfolioReturn`, `calculateDiversificationScore`, `calculatePortfolioVolatility`); no NaN or Infinity on any page |
| Recommended presets | conservative 45/15/35/5, moderate 25/25/35/15, aggressive 15/30/25/30, **each 100%** (unit test). The member page showed the moderate preset "Cash 25%, Gold 25%, Government Securities 35%, Foreign Currency 15%". |
| Tool defaults | explorer 30/25/30/15, scenario simulator 30/25/30/15, Portfolio Purchasing Power 15/10/25/10/20/15/5, **each 100%** (unit test) |
| Not-advice label | visible on the member page: "An illustrative preset for comparison, not personal investment advice." |

**For owner review (not changed):** a member whose saved allocation held `psx`/`equities` sees a total below 100% (amber) until they adjust a weight. The maths stays correct, but the display is a visible reminder.

## 11. Ownership and isolation

No second member was created, and no real member id was used or listed.

| Check | Result |
|---|---|
| Anonymous key on `user_economic_profile`, `profile_history`, `calculation_snapshots`, `user_preferences` (all rows, and by the member's id) | **refused: HTTP 401, Postgres 42501 (permission denied)** on every table. Staging grants `anon` nothing on these tables (0054), which is stronger than an empty result. (My test's expectation was "an empty list", so it logged FAIL; the real outcome is a refusal. On Production, `anon` still has table grants until 0058, and row level security returns no rows; that was verified in earlier audits.) |
| Member: unfiltered profile read | exactly 1 row, its own |
| Member: profile history | only its own row |
| Member: read a different (random, non-existent) id | 0 rows |
| Member: update a different id | 200 with 0 rows changed |
| Member: create a profile for a different id | **403** (row level security `with check`) |
| Member's own row after the probes | fingerprint unchanged |
| Guest opening the Lab page | redirected to `/login` |
| Policies or grants changed | none (no schema, policy or grant statement was run) |

## 12. Regression tests (after the copy fix)

| Suite | Result |
|---|---|
| Stock-market removal suite (58 tests, including the new copy test; corrected from "59" on 29 Nov), Decision Lab tests, profile and Supabase tests, access policy and access surfaces, assistant routes, market snapshot, news, datasets, secret guard | **613 / 613** (20 files) |
| Full Vitest suite | **3,590 / 3,591**; the only failure is the known Windows line-ending test (`migrationGrants › guard mutant…`) |
| TypeScript | clean (apart from Next's stale generated `.next/dev/types` entry) |
| ESLint | 5 errors / 20 warnings (baseline) |
| Staging-connected rebuild with the fix | compiled. The client and server bundles contain the new copy (9 files) and **0** files with the old copy. The only remaining "equities" strings are the profile filter's ids and two economic-calendar commentary sentences about rate decisions (general market context, not a Lab asset). |

No assertion was weakened. The only test change is a new assertion.

## 13. Defect, limitations and unexpected behaviour

1. **Defect (fixed locally, not deployed): leftover "equities" copy.** The explorer's tool-card description and page subtitle said "Experiment with cash, gold, equities …":
   - in English, in Urdu ("ایکویٹیز") and in Roman Urdu;
   - shown on the explorer page and the Lab hub.

   The removal had dropped the equities bucket but missed this copy; the earlier source scan only looked for named instruments.
   - **Fix:** six strings in `src/lib/i18n/translations/{en,ur,rm}.ts` now read "cash, gold, government securities and foreign currency".
   - **Guard:** a new test in `src/lib/stockMarketRemoval.test.ts` fails if any translation offers "equities".
   - **Not done:** the member session was not repeated for this copy-only change. The rebuilt bundles were checked instead, to avoid creating a third test account.
2. **Run 1 aborted** because of the test script's service-role reads (§5). Its account was deleted and the staging baseline verified unchanged before run 2.
3. **Anonymous-key checks** logged FAIL only because they expected an empty list. The refusal is stronger (§11).
4. **The explorer total shows 70%/80%** for a migrated legacy profile (§10): expected, owner-visible.

## 14. Cleanup

| Check | Result |
|---|---|
| Signed out | `POST /auth/v1/logout?scope=global` → 204 (all sessions revoked); browser closed |
| Account deleted (run 2) | admin `DELETE` → 200; lookup afterwards → **404** |
| Leftovers for the run-2 member (read-only SQL, filtered by its id) | `auth.users` 0, `user_economic_profile` 0, `profile_history` 0, `calculation_snapshots` 0, `user_preferences` 0 |
| Run-1 account | deleted (lookup 404); baseline verified unchanged after it |
| Staging as a whole (read-only aggregate, before vs after both runs) | identical: `auth.users` 2, profiles 1, history 1, snapshots 0, preferences 0; the content fingerprints of existing profiles, history, snapshots and preferences are identical; 0 profiles anywhere still holding `psx`/`equities` |

**So:** no synthetic data remains, and no pre-existing staging record changed.

## 15. Recommendation for the Production deployment

**Profile handling is ready.**

**Deploy a commit that includes the copy fix.** Otherwise members will still read "equities" in the explorer description. The fix and this report are currently **uncommitted**, like the two Production step reports. Commit them together (with your approval) before step 4, and deploy that commit.

**The other step 4 prerequisites still stand:**
- your explicit approval;
- your GA4 decision.

**Evidence** (outside the repository): `C:\Users\farza\peic-incident-s1-evidence\staging-member-profile\`. It holds:
- the before, after-read and after-save rows of the synthetic member (synthetic data only);
- the session output;
- screenshots;
- the baseline captures;
- the leftover query.

No credentials or tokens are in any file.
