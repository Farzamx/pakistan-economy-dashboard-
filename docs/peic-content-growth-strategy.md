# PEIC content growth strategy

29 Nov 2026. **Scope:** Pakistan's economy (indicators, currencies, commodities, interest rates and government securities, public finances, the economic calendar, and education).

**No stock-market content:** no KSE-100, PSX, ETFs or equities.

**Audiences:**
- **Primary:** analysts, journalists, and finance and business professionals.
- **Secondary:** economics and finance students; general readers and overseas Pakistanis.

These are explained in `docs/peic-marketing-audit.md` §3.

## 1. Principles

1. **Upgrade before adding.** 32 template pages run about 420–680 words. Bringing about ten high-intent ones up to the standard of the flagship pages is worth more than new thin pages. Don't create hundreds of pages.
2. **Release-driven.** Pakistan's economy has a public release rhythm (PBS CPI each month, SBP policy decisions, fortnightly T-bill auctions, weekly reserves and monthly external-sector data). Every release is a reason to publish one short, dated note and to update the indicator page.
3. **Every claim is traceable.** Each figure names the official source, the observation period and the publication date, and links to the source (the standard in the audit, §7).
4. **Explain, don't predict.** Summarise official outlooks with attribution. PEIC publishes no forecasts of its own and no investment advice.
5. **One page per intent.** Notes link to the indicator page, which stays the canonical "latest" page; notes are dated archives.

## 2. Content pillars

### Pillar 1: Pakistan economic indicators
- **Evergreen:**
  - "Pakistan's economy at a glance: how to read the key indicators";
  - "CPI, SPI and WPI: which inflation number to use";
  - "GDP in Pakistan: provisional, final and revised".
- **Timely:** "CPI [month]: inflation at X%. What drove it" (on PBS release day).
- **Data explainers:** "Food vs core: what's driving inflation this year", using CPI group contributions (PEIC holds them).
- **Visuals:** contribution bars and a 24-month line, both with source and date stamped.
- **FAQ:** "When is Pakistan's CPI released?"; "Why do PBS and SBP report slightly different numbers?"
- **Links:** `/inflation-rate-pakistan`, `/pakistan-core-inflation`, `/pakistan-food-inflation`, `/weekly-inflation-pakistan`, `/gdp-growth-pakistan`.

### Pillar 2: Monetary policy and interest rates
- **Evergreen:**
  - "How the SBP policy rate works";
  - "What is KIBOR and how is it set";
  - "How T-bill auctions work";
  - "Real interest rate: policy rate minus inflation" (derived, labelled).
- **Timely:**
  - an MPC-day note: "SBP holds/raises/cuts to X%: what the statement said" (quoting the MPS with a link);
  - an auction note: "T-bill auction: cut-off yields moved X bp".
- **Visuals:** the policy-rate step chart with decision markers; the yield curve before and after the decision.
- **Links:** `/pakistan-interest-rate`, `/pakistan-kibor-rates`, `/pakistan-t-bill-rates`, `/pakistan-bond-yields`.

### Pillar 3: Public finance and government debt
- **Evergreen:**
  - "Which debt number is right? Federal, general government, gross and net";
  - "Fiscal deficit vs primary balance".
- **Timely:**
  - a quarterly fiscal operations note;
  - an Annual Debt Review summary;
  - budget-week explainers (June).
- **Visuals:** debt composition (domestic/external) and interest cost as a share of revenue, each with its exact basis named.
- **Links:** `/pakistan-government-debt`, `/pakistan-fiscal-deficit`, `/pakistan-external-debt`.

### Pillar 4: External sector and currency
- **Evergreen:**
  - "Interbank vs open market: why there are two dollar rates";
  - "What the current account tells you";
  - "Remittances: where they come from".
- **Timely:**
  - a weekly reserves note (once the reserves pipeline is current; see risk 2 in the audit);
  - monthly current account and remittances notes.
- **Visuals:** reserves vs import cover; the remittance seasonality chart.
- **Links:** `/usd-pkr-exchange-rate`, `/foreign-exchange-reserves-pakistan`, `/current-account-deficit-pakistan`, `/pakistan-remittances`, `/pakistan-trade-deficit`.

### Pillar 5: Economic calendar and events
- **Evergreen:** "Pakistan's economic release calendar explained: who publishes what and when".
- **Timely:**
  - a monthly "what's coming" post (MPC, CPI, auctions);
  - after each release, a link to the note.
- **Dependency:** a public read-only upcoming-releases page (needs an access decision). Alerts stay members-only.

### Pillar 6: Economic education
- **Evergreen, 5 public explainers** with embedded live PEIC charts:
  - inflation;
  - interest rates;
  - exchange rates;
  - the budget;
  - the balance of payments.
- **The Academy stays the members' path.**
- **For students:** a "data for your assignment: how to cite PEIC and the official source" guide.
- **Languages:** Urdu versions of the five explainers only after the English versions prove useful (translation quality over quantity).

## 3. Cadence (sized for a small team)

| Cadence | What | Time (estimate) |
|---|---|---|
| Per release (about 6–10 a month) | update the indicator page, plus a 150–300-word dated note for CPI, policy rate, T-bill auction, reserves (weekly; may be bundled), current account, remittances | 30–60 min each |
| Weekly | "Pakistan Economic Snapshot": 5 figures with source and date, linking to the pages (reuse Macro Intelligence once public) | about 1 h |
| Every 2 weeks | one evergreen explainer or one template-page upgrade (the A-list in `docs/thin-pages-priority.md` first) | 3–5 h |
| Monthly | calendar preview; review stale badges and pipeline health before publishing | about 1 h |

**If capacity is one person:** do the CPI and policy-rate notes, the weekly snapshot and one upgrade a fortnight. Skip the rest rather than publishing thin pieces.

## 4. Formats

- **Indicator pages:** the canonical "latest". Each has these sections:
  - value with source and date;
  - chart and table;
  - what it is;
  - how it's compiled;
  - why it matters;
  - historical context;
  - related links;
  - FAQ;
  - sources and limitations.
- **Dated notes:** release-day pieces of 150–300 words, one chart, a "source and publication date" box, and a link to the indicator page.
- **Explainers:** 800–1,500 words, with live charts, definitions and worked examples.
- **Shareable chart images:** one per note, with the source, the observation date and `pakeconintel.com/<page>` stamped on the image.

## 5. Distribution

| Channel | Format | Frequency | Rule |
|---|---|---|---|
| LinkedIn (primary) | the note's chart image + 3 lines + link | per release | figure, source, date, link. No hype. |
| X / Twitter | the same image, shorter text | per release | the same |
| WhatsApp channel (optional) | the weekly snapshot | weekly | opt-in only |
| University outreach | explainers + "how to cite" | each term | e-mail faculty and student societies directly; no spam |
| Journalists | dated chart images + methodology link | as relevant | offer, don't push; correct errors publicly |

**Suggested series:**
- Weekly Pakistan Economic Snapshot;
- Inflation explainer (monthly);
- SBP policy-rate breakdown (each decision);
- PKR and external-sector update (monthly);
- Monthly economic calendar;
- Public debt and fiscal highlights (quarterly).

## 6. Source-citation requirements (mandatory)

Each published figure carries:
1. **Value with unit and basis** (YoY %, PKR per USD interbank, USD bn end of period).
2. **The official source by name**, with a link: "PBS CPI press release, Oct 2026"; "SBP Monetary Policy Statement, 26 Oct 2026".
3. **Observation period and publication date.**
4. **Type:** official / derived (with the formula) / estimate (with who estimated it).
5. **Freshness:** if PEIC's figure is stale or a saved fallback, say so; don't publish it as current.

## 7. Quality standards and checklist

- [ ] The figure matches the official source on the publication date (checked by a person).
- [ ] Units, base years and FY vs calendar year are stated.
- [ ] No "live" claim for monthly or annual data.
- [ ] Neutral, non-sensational headline; no prediction stated as fact.
- [ ] The links work and point to the canonical indicator page.
- [ ] Mobile check (390 px).
- [ ] Corrections are logged on the note if anything changes.
