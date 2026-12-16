# Pakistan Public Debt Tracker — methodology

This page explains what the Public Debt Tracker (`/debt-tracker`) shows, where each figure comes from, and how the moving "live" number is made.
It is written for readers, not engineers. The engineering detail is in the code comments of `src/lib/debt/`.

## The one rule

**Pakistan does not publish its debt in real time.** The State Bank of Pakistan (SBP) publishes the stock of public debt once a quarter, a few weeks
after each quarter ends. Every figure marked **Official** on the page is a number an official source printed. The moving counter is
**an estimate made by PEIC's model**, and it is always labelled **"Estimated · live model"**. The **Official only** switch replaces it with the latest
published figure.

## What "public debt" means here

The headline is SBP's **gross public debt**: the government's domestic debt, plus its external debt, plus its borrowing from the IMF.

It does **not** include:

- debt of public-sector enterprises or the private sector;
- government **guarantees** (shown separately; they become debt only if called);
- the wider **"total debt and liabilities"** or **"total external debt and liabilities"** measures (shown under *Related measures that are not public debt*).

The **FRDLA** measure (gross public debt minus the government's bank deposits, the legal measure under the Fiscal Responsibility and Debt Limitation Act) is shown for
comparison. It is not added to the headline.

The Ministry of Finance (MoF) uses a slightly different definition in its *Annual Debt Review*. For end-June 2026 it reports PKR 86,715 billion, and SBP
PKR 86,668 billion. The page shows both and labels each. It does not adjust one to match the other.

## Sources

| What | Source | How often |
|---|---|---|
| Debt stock, domestic / external / IMF, FRDLA | State Bank of Pakistan, *Pakistan's Debt and Liabilities* (EasyData series and Summary PDF) | Quarterly |
| Debt-to-GDP | SBP (and MoF for comparison) | Yearly (fiscal year) |
| Debt by instrument and by creditor, interest expense, external servicing, guarantees, international bonds, timeline events | Ministry of Finance, *Annual Debt Review FY-26* | Yearly |
| PKR per USD for conversions | SBP quarter-end rates printed in the debt summary | Quarterly |
| Population (for debt per person) | Pakistan Bureau of Statistics, Digital Census 2023: 241,499,431 | Census |

Every source file is kept with its SHA-256 fingerprint and retrieval date. The page's tables are rebuilt from those files by a script that refuses to run
if a file changed or a printed total does not add up. Nothing is typed in by hand.

## How the live estimate is made (model `pdt-trend-yoy-1`)

1. **Start from the latest official figure.** This is SBP's gross public debt at the end of the latest published quarter (at present 30 Sep 2026,
   provisional: PKR 85,668.2 billion). The clock starts at midnight Pakistan time after that day. At that instant the estimate equals the official figure exactly.
2. **Measure the pace over the last official year.** Domestic debt: its change in rupees over the last four quarters, divided by the number of days.
   External debt including IMF: its change **in US dollars** over the same year, per day. Dollars are used so that a past move in the exchange
   rate is not repeated as if it were new borrowing.
3. **Carry that pace forward.** Estimate = official figure + domestic pace × days + external pace (USD) × days × the SBP exchange rate on the official date.
   The model makes **no exchange-rate forecast**. A rupee move would change the true figure, and the model cannot know it.
4. **Stop after 183 days.** If no new official figure has arrived by then, the counter stops and says *"Model paused · awaiting new official data"*.
   It does not invent another quarter.
5. **Show a range.** The *range* on the "Estimated current debt" card spans the slowest and fastest daily pace seen in the last four separate quarters.
   It shows how uncertain the pace is. It is not a statistical confidence interval.

The pace comes from published numbers only; there is no hand-set growth rate. Interest is not added separately: interest paid
with new borrowing is already part of the debt stock, so adding it would count it twice.

The counter in your browser only replays the same formula from a snapshot the server calculated. It does not have a rate of its own.
It checks back with the server every 15 minutes, not every second.
With *reduced motion* turned on in your system, the digits do not roll and the number updates about every five seconds.

**When a new quarter is published**, the official figure, the pace and the range are all recalculated from it. The estimate then jumps to the new
official figure. The size of that jump is how wrong the model was.

### What the model cannot predict

New loans, IMF tranches, deposit rollovers, debt buybacks, exchange-rate moves and revisions by SBP. A single large transaction can move the true figure by more
than weeks of modelled change. The estimate is a guide to the pace, not a measurement.

## Other figures on the page

- **Debt per person**: official gross public debt ÷ 241,499,431 (Census 2023). The census covers the four provinces and Islamabad, not AJK or
  Gilgit-Baltistan. This is a scale comparison, not an amount anyone owes personally.
- **Year-on-year growth**: compares the same quarter a year earlier. Before June 2010 SBP published only yearly figures, so growth is not shown there.
- **Interest ÷ net federal revenue**: the federal interest expense (MoF) divided by net federal revenue after provincial transfers (MoF).
- **External servicing**: principal plus interest paid on external public debt in the fiscal year (MoF, USD). Domestic principal repayments are not
  shown as "servicing": they are mostly Treasury-bill rollovers and would not mean anything.
- **Composition** (instrument, creditor): the MoF's end-June tables, under the MoF's definition, so their totals differ slightly from SBP's.

## Checks the data passes before it is shown

- Domestic + external + IMF equals SBP's gross total in every quarter (within SBP's rounding).
- Values are positive, dates are quarter ends in order, and the units are PKR billion.
- The MoF tables add up to their own printed totals (a difference of up to 2 units, PKR billion or USD million, the effect of printed rounding, is reported).
- A change of more than 8% in a single quarter is reported for review, not hidden or "corrected".
- A future quarter is checked the same way before it is accepted. Any change to an existing figure is treated as a revision and recorded.

## Updating

The figures are rebuilt from newly downloaded official files with `npx tsx scripts/buildDebtTracker.ts` (and `scripts/buildGovernmentDebt.ts` for the SBP series).
The tests then compare the rebuilt data with the committed copy. There is no automatic scraping.
