// Indicator profiles for the public indicator pages (growth phase, 2 Dec 2026; docs/peic-content-seo-audit.md).
//
// The audit of the 43 public pages found that most indicator pages said what a figure is but not how to read a rise or a fall, how it is compiled or what
// it cannot show; 26 of the 31 pages on the shared template filled neither the methodology nor the limitations slot. SeoPageLayout uses this registry for
// the slots a page does not fill itself.
//
// Rules for everything written here:
//   - Definitions and reading guidance only: no figure, date, ranking or forecast. Anything that changes with time comes from the page's own data.
//   - Source and frequency statements match the data layer (src/lib/data/*) and the Methodology page.
//   - Where PEIC computes something, it says so. Where a series is a delayed market quote, it says so and never calls it live.
//   - Nothing here is advice. The shared disclaimer (PublicDisclaimer) and the Methodology page carry the general statement.

export interface IndicatorProfile {
  /** How to read a rise and a fall. Two short sentences, one for each direction. */
  reading: { higher: string; lower: string };
  /** How the figure is compiled. Omitted when the page already supplies its own. */
  methodology?: string[];
  /** What the figure cannot show. Omitted when the page already supplies its own. */
  limitations?: string[];
}

const DELAYED_QUOTE =
  "The price is a delayed quote from a market-data service, not a live trading feed, and is not suitable for trading decisions.";
const NO_FORECAST = "This page reports observations and does not forecast.";

export const INDICATOR_PROFILES: Record<string, IndicatorProfile> = {
  // ── Commodities and global markets ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  "/brent-crude-oil-price": {
    reading: {
      higher: "A higher Brent price raises what Pakistan pays for imported oil, which tends to widen the import bill and add pressure on the current account, the rupee and fuel-linked prices.",
      lower: "A lower Brent price eases the import bill and fuel-linked inflation pressure, although weaker oil prices can also affect oil-exporting economies where many Pakistanis work.",
    },
    methodology: ["The figure is the Brent crude oil futures price in US dollars per barrel from Yahoo Finance. If that quote is unavailable, the latest daily spot price from FRED is shown instead, and the page's source label says which was used. The long history is the monthly close of the futures series."],
    limitations: [DELAYED_QUOTE, "A futures benchmark is not the price Pakistan actually pays: cargo prices depend on contract terms, freight and premiums.", NO_FORECAST],
  },
  "/wti-crude-oil-price": {
    reading: {
      higher: "A higher WTI price signals firmer global oil prices, which usually feeds through to a higher import bill and fuel-linked inflation for oil-importing Pakistan.",
      lower: "A lower WTI price signals softer global oil prices, which usually eases pressure on the import bill and on fuel-linked prices.",
    },
    methodology: ["The figure is the West Texas Intermediate (WTI) crude oil futures price in US dollars per barrel from Yahoo Finance. If that quote is unavailable, the latest daily spot price from FRED is shown instead, and the page's source label says which was used. The long history is the monthly close of the futures series."],
    limitations: [DELAYED_QUOTE, "WTI is the US benchmark. Pakistan's oil import prices are more closely linked to Brent and other Middle East grades, so use this page as a broad signal of direction.", NO_FORECAST],
  },
  "/natural-gas-price": {
    reading: {
      higher: "A higher Henry Hub price signals tighter global gas conditions, which can raise the cost of imported gas and energy-intensive production.",
      lower: "A lower Henry Hub price signals easier global gas conditions, which can ease energy costs, though local tariffs and supply contracts matter more for what Pakistani consumers pay.",
    },
    methodology: ["The figure is the Henry Hub natural gas futures price in US dollars per million BTU from Yahoo Finance. If that quote is unavailable, the latest daily spot price from FRED is shown instead, and the page's source label says which was used. The long history is the monthly close of the futures series."],
    limitations: [DELAYED_QUOTE, "Henry Hub is a US benchmark. Much of Pakistan's imported LNG is priced against other benchmarks, often linked to oil, so this is a broad global signal and not Pakistan's actual gas cost.", NO_FORECAST],
  },
  "/gold-price-pakistan": {
    reading: {
      higher: "The rupee price of gold rises when the international dollar price rises, when the rupee weakens against the dollar, or both. A rise therefore does not always mean gold itself became more valuable in dollars.",
      lower: "The rupee price of gold falls when the dollar price falls, when the rupee strengthens, or both. Check the dollar price and the USD/PKR rate to see which one moved.",
    },
    methodology: ["The international gold price comes from a market-data service; the page's source label names it (currently COMEX gold futures via Yahoo Finance, not a spot quote). PEIC converts it to rupees per gram and per tola using the exchange rate on the page (1 tola = 11.6638 grams). The conversion is PEIC's own calculation."],
    limitations: [DELAYED_QUOTE, "The rupee figures are a conversion of the international price, not a quote from Pakistan's local bullion market, which adds premiums, duties and making charges.", NO_FORECAST],
  },
  "/silver-price-pakistan": {
    reading: {
      higher: "The rupee price of silver rises when the international dollar price rises, when the rupee weakens, or both.",
      lower: "The rupee price of silver falls when the dollar price falls, when the rupee strengthens, or both. Silver also tracks industrial demand, so it can move differently from gold.",
    },
    methodology: ["The international silver price comes from a market-data service; the page's source label names it (currently COMEX silver futures via Yahoo Finance, not a spot quote). PEIC converts it to rupees using the exchange rate on the page. The conversion is PEIC's own calculation."],
    limitations: [DELAYED_QUOTE, "The rupee figures are a conversion of the international price, not a local bullion-market quote.", NO_FORECAST],
  },
  "/us-dollar-index": {
    reading: {
      higher: "A higher Dollar Index means the dollar is stronger against a basket of major currencies. That tends to put pressure on emerging-market currencies such as the rupee and to raise the cost of dollar-denominated imports and debt.",
      lower: "A lower Dollar Index means a weaker dollar, which usually relieves that pressure and can make dollar-priced commodities cheaper in other currencies.",
    },
    methodology: ["The figure is the US Dollar Index (DXY), which measures the dollar against a basket of major currencies, from a market-data service. The long history is the monthly close of the same series."],
    limitations: [DELAYED_QUOTE, "The basket is dominated by the euro and other advanced-economy currencies and does not include the rupee, so it is a backdrop for the rupee, not a measure of it.", NO_FORECAST],
  },
  "/us-10-year-treasury-yield": {
    reading: {
      higher: "A higher US 10-year yield raises the return investors can earn on a benchmark safe asset. That tends to raise global borrowing costs and can reduce appetite for emerging-market debt, including Pakistan's.",
      lower: "A lower US 10-year yield eases global borrowing costs and can support capital flows to emerging markets.",
    },
    methodology: ["The figure is the market yield on US Treasury securities at 10-year constant maturity from the Federal Reserve Bank of St. Louis (FRED), daily. If FRED is unavailable, a market quote from Yahoo Finance is shown and the page's source label says so."],
    limitations: ["FRED publishes the daily yield with a lag of a day or more, so it is not the current trading level.", "A US yield does not set Pakistan's own borrowing cost; it is one external influence among many.", NO_FORECAST],
  },
  "/fed-funds-rate": {
    reading: {
      higher: "A higher US federal funds rate tightens global dollar financing. It can raise the cost of dollar borrowing for countries like Pakistan and draw capital toward US assets.",
      lower: "A lower federal funds rate loosens global dollar financing and can ease pressure on emerging-market currencies and borrowing costs.",
    },
    methodology: ["The figure is the US effective federal funds rate, the overnight rate at which US banks lend reserves to each other, from the Federal Reserve Bank of St. Louis (FRED, series DFF). It is shown as published."],
    limitations: ["The effective rate moves within the target range the Federal Reserve sets, so it can change slightly without a policy decision.", "It describes US policy, not Pakistan's. The State Bank of Pakistan sets its own policy rate.", NO_FORECAST],
  },

  // ── Exchange rates ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  "/usd-pkr-exchange-rate": {
    reading: {
      higher: "A higher USD/PKR figure means more rupees are needed to buy one dollar: the rupee is weaker. That raises the rupee cost of imports and of dollar debt, and increases the rupee value of dollar earnings such as remittances.",
      lower: "A lower USD/PKR figure means the rupee is stronger. That reduces the rupee cost of imports and dollar debt, and lowers the rupee value of dollar earnings.",
    },
  },
  "/eur-to-pkr-exchange-rate": {
    reading: {
      higher: "A higher EUR/PKR figure means more rupees per euro: the rupee is weaker against the euro, which raises the rupee cost of euro-priced imports and raises the rupee value of euro earnings.",
      lower: "A lower EUR/PKR figure means the rupee is stronger against the euro, or the euro is weaker against the dollar and therefore the rupee. Compare with USD/PKR to see which.",
    },
    methodology: ["The figure is a market cross-rate from a market-data service (Yahoo Finance), refreshed through the day. It is a delayed indicative quote."],
    limitations: ["This is a market rate, not the rate a bank or exchange company will offer; their buying and selling rates include a spread.", "No historical EUR/PKR series is published by the State Bank of Pakistan, so this page shows the latest rate only.", NO_FORECAST],
  },
  "/gbp-to-pkr-exchange-rate": {
    reading: {
      higher: "A higher GBP/PKR figure means more rupees per pound: the rupee is weaker against sterling, which raises the rupee cost of sterling-priced imports and the rupee value of earnings sent from the UK.",
      lower: "A lower GBP/PKR figure means the rupee is stronger against sterling, or sterling is weaker against the dollar. Compare with USD/PKR to see which.",
    },
    methodology: ["The figure is a market cross-rate from a market-data service (Yahoo Finance), refreshed through the day. It is a delayed indicative quote."],
    limitations: ["This is a market rate, not the rate a bank or exchange company will offer; their buying and selling rates include a spread.", "No historical GBP/PKR series is published by the State Bank of Pakistan, so this page shows the latest rate only.", NO_FORECAST],
  },
  "/sar-to-pkr-exchange-rate": {
    reading: {
      higher: "A higher SAR/PKR figure means more rupees per riyal: the rupee is weaker against the Saudi riyal, which raises the rupee value of earnings sent home from Saudi Arabia.",
      lower: "A lower SAR/PKR figure means the rupee is stronger against the riyal. The riyal is closely tied to the dollar, so this usually mirrors USD/PKR.",
    },
    methodology: ["The figure is a market cross-rate from a market-data service (Yahoo Finance), refreshed through the day. It is a delayed indicative quote."],
    limitations: ["This is a market rate, not the rate a bank or exchange company will offer; their buying and selling rates include a spread.", "No historical SAR/PKR series is published by the State Bank of Pakistan, so this page shows the latest rate only.", NO_FORECAST],
  },
  "/pakistan-real-effective-exchange-rate": {
    reading: {
      higher: "A rising REER means the rupee has strengthened in real terms against Pakistan's trading partners, after allowing for inflation differences. Exports become relatively more expensive and imports relatively cheaper.",
      lower: "A falling REER means the rupee has weakened in real terms, which tends to support export competitiveness and make imports relatively dearer.",
    },
    methodology: ["The figure is the Real Effective Exchange Rate index published by the State Bank of Pakistan through SBP EasyData, monthly. It weights the rupee's exchange rates against trading partners and adjusts for relative price levels."],
    limitations: ["It is an index relative to a base period, so the level matters less than the direction.", "It is published monthly with a delay, and the latest values can be revised.", NO_FORECAST],
  },

  // ── Inflation and prices ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  "/pakistan-core-inflation": {
    reading: {
      higher: "Rising core inflation means price pressure is broad and persistent, not just from food and energy swings. The State Bank weighs it when setting the policy rate.",
      lower: "Falling core inflation suggests underlying price pressure is easing (prices still rise while the rate is positive). A gap between headline and core inflation points to food or energy prices.",
    },
    methodology: ["The figure is urban non-food non-energy (NFNE) core inflation, year on year. It comes from the State Bank of Pakistan's EasyData service, and a newer figure from the Pakistan Bureau of Statistics replaces it once PBS has published it."],
    limitations: ["It excludes food and energy by design, so it can understate what households feel when those prices rise.", "It covers urban areas only.", "The latest month can be revised. " + NO_FORECAST],
  },
  "/pakistan-food-inflation": {
    reading: {
      higher: "Higher food inflation means food prices are rising faster than before. It hurts lower-income households most because food takes a larger share of their budgets.",
      lower: "Lower food inflation means food prices are rising more slowly, not that they have fallen (unless the rate is negative). It can also reflect a high base a year earlier, so check the monthly change.",
    },
    methodology: ["The figure is urban food price inflation, year on year, from the State Bank of Pakistan's EasyData service."],
    limitations: ["It covers urban food prices only. The national figure, rural prices and individual items can differ.", "Year-on-year changes depend on the base month a year earlier.", NO_FORECAST],
  },
  "/pakistan-wholesale-inflation": {
    reading: {
      higher: "Rising wholesale (WPI) inflation means producers and traders are paying more. Part of that is often passed on to consumers later.",
      lower: "Falling WPI inflation suggests easing cost pressure at the producer level, which can ease retail inflation with a lag.",
    },
    methodology: ["The figure is Wholesale Price Index inflation, year on year, from the State Bank of Pakistan's EasyData service, based on the Pakistan Bureau of Statistics series."],
    limitations: ["WPI measures wholesale prices of a set of goods, not what consumers pay, and the link to retail prices is loose and delayed.", "The latest month can be revised. " + NO_FORECAST],
  },
  "/weekly-inflation-pakistan": {
    reading: {
      higher: "A higher SPI inflation rate means the prices of a basket of essential items are rising faster than a year earlier. It is an early signal of price pressure before the monthly CPI.",
      lower: "A lower rate means those prices are rising more slowly than before, not necessarily falling. Weekly figures swing with perishable foods, so look at several weeks.",
    },
    methodology: ["The Sensitive Price Indicator (SPI) is published weekly by the Pakistan Bureau of Statistics. PEIC reads the figure from the PBS spreadsheet."],
    limitations: ["The SPI covers a narrow basket of essential items and is not the official consumer price index.", "Weekly values are volatile because of seasonal and perishable items.", "If PBS does not publish, the page does not update and does not estimate a value."],
  },

  // ── Money and rates ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  "/pakistan-money-supply": {
    reading: {
      higher: "A larger money stock means more money in the economy. What matters is how fast it grows: growth well above the growth of real output can, over time, add to inflation pressure.",
      lower: "A smaller stock, or slower growth, means tighter monetary conditions. Weekly values move for seasonal reasons, so compare with the same period a year earlier.",
    },
  },
  "/pakistan-private-credit-growth": {
    reading: {
      higher: "A higher growth rate means bank lending to the private sector is expanding faster, which usually supports investment and activity but can also add to demand and inflation pressure.",
      lower: "A lower growth rate means lending is expanding more slowly. It often follows higher interest rates. A negative rate means the amount of credit is below its level a year earlier.",
    },
    methodology: ["The figure is the growth of bank credit to the private sector, from the State Bank of Pakistan's EasyData service."],
    limitations: ["It measures lending to the private sector only, not government borrowing from banks.", "Growth rates can be affected by the base period a year earlier.", "Recent values can be revised. " + NO_FORECAST],
  },

  // ── External sector ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  "/foreign-exchange-reserves-pakistan": {
    reading: {
      higher: "Rising reserves mean a larger cushion to pay for imports and debt service and to steady the rupee. Check whether the rise comes from export or remittance earnings or from borrowing and rollovers.",
      lower: "Falling reserves mean the cushion is being drawn down, for example to pay debts or fund imports. Reserves are usually judged in months of import cover.",
    },
  },
  "/pakistan-bank-reserves": {
    reading: {
      higher: "Rising commercial-bank reserves mean banks hold more foreign currency, adding to the country's total liquid foreign exchange resources.",
      lower: "Falling commercial-bank reserves reduce those resources and can reflect banks funding imports or repaying foreign liabilities.",
    },
    methodology: ["The figure is the net foreign exchange reserves held by commercial banks, from the State Bank of Pakistan's EasyData service. Together with the State Bank's own reserves they make up total liquid foreign exchange reserves."],
    limitations: ["It excludes the State Bank of Pakistan's own reserves, which are the better-known figure.", "Bank reserves belong to the banks and are not held by the government.", "The latest value can be revised."],
  },
  "/current-account-deficit-pakistan": {
    reading: {
      higher: "A higher (more positive) balance, or a smaller deficit, means Pakistan earned more foreign currency than it paid out, reducing the need for external financing.",
      lower: "A lower (more negative) balance, or a larger deficit, means Pakistan paid out more than it earned and must be financed by borrowing, investment inflows or reserves.",
    },
    methodology: ["The figure is the current account balance in US dollars from the State Bank of Pakistan's balance-of-payments statistics (BPM6 basis), monthly. It covers goods, services, primary income and secondary income, including remittances."],
    limitations: ["One month is a noisy signal; compare several months or the fiscal-year total.", "Balance-of-payments figures are revised.", NO_FORECAST],
  },
  "/pakistan-trade-deficit": {
    reading: {
      higher: "A smaller trade deficit (or a surplus) means exports are covering more of the import bill, which reduces pressure on reserves and the rupee.",
      lower: "A wider trade deficit means imports are outrunning exports, increasing the need for foreign currency from other sources.",
    },
    methodology: ["The figure is the goods trade balance (exports minus imports), in US dollars, from the State Bank of Pakistan's EasyData service. A newer Pakistan Bureau of Statistics figure replaces it once PBS has published it."],
    limitations: ["It covers goods only. Services trade and remittances are part of the current account, not this figure.", "Monthly values are seasonal and the latest month can be revised.", NO_FORECAST],
  },
  "/pakistan-exports": {
    reading: {
      higher: "Rising exports bring in more foreign currency and support the trade balance and reserves.",
      lower: "Falling exports reduce that inflow. Check whether the cause is lower prices, lower volumes or fewer working days.",
    },
    methodology: ["The figure is goods exports on a free-on-board (FOB) basis, balance-of-payments (BPM6) definition, in US dollars, from the State Bank of Pakistan's EasyData service. A newer Pakistan Bureau of Statistics figure replaces it once PBS has published it."],
    limitations: ["It covers goods only, not services exports.", "The two sources use different definitions, so the figure can change when the source changes.", "The latest month can be revised."],
  },
  "/pakistan-imports": {
    reading: {
      higher: "Rising imports increase the demand for foreign currency. They can reflect stronger activity, higher oil prices or stockpiling, so look at the composition.",
      lower: "Falling imports reduce pressure on reserves, but a fall can also signal weaker demand or import restrictions.",
    },
    methodology: ["The figure is goods imports on a free-on-board (FOB) basis, balance-of-payments (BPM6) definition, in US dollars, from the State Bank of Pakistan's EasyData service. A newer Pakistan Bureau of Statistics figure replaces it once PBS has published it."],
    limitations: ["It covers goods only, not services imports.", "The two sources use different definitions, so the figure can change when the source changes.", "The latest month can be revised."],
  },
  "/pakistan-remittances": {
    reading: {
      higher: "Rising remittances add foreign currency, support the current account and reserves, and raise household incomes that depend on them.",
      lower: "Falling remittances reduce that support. Monthly values also swing with religious holidays, so compare with the same month a year earlier.",
    },
    methodology: ["The figure is workers' remittances in US dollars from the State Bank of Pakistan's EasyData service (balance-of-payments data), monthly."],
    limitations: ["It records transfers received through official channels; money moved informally is not counted.", "Monthly values are seasonal.", "The latest month can be revised. " + NO_FORECAST],
  },
  "/fdi-in-pakistan": {
    reading: {
      higher: "Higher net foreign direct investment means more long-term capital came in than went out, which helps finance the external gap without adding debt.",
      lower: "Lower net foreign direct investment means less of that financing. It can come from fewer new investments, from investors taking money out, or from a large one-off deal in the earlier period.",
    },
    methodology: ["The figure is net foreign direct investment into Pakistan in US dollars (investment coming in minus investment leaving), from the State Bank of Pakistan's EasyData service, monthly."],
    limitations: ["A net figure can hide large inflows and outflows that offset each other.", "Large one-off transactions can dominate a single month.", "The latest month can be revised."],
  },
  "/pakistan-external-debt": {
    reading: {
      higher: "A rising external debt stock means larger future repayment obligations in foreign currency. A rising stock is not a problem in itself; compare it with reserves, exports and GDP.",
      lower: "A falling stock can mean repayments exceeded new borrowing, or that the currencies the debt is denominated in lost value against the dollar.",
    },
    methodology: ["The figure is Pakistan's total external debt and liabilities in US dollars, as published by the State Bank of Pakistan, quarterly."],
    limitations: ["It is a stock at a point in time, not a flow, and it does not show repayment schedules.", "It combines public and private debt and other liabilities; the components differ in risk.", "Recent quarters can be revised."],
  },
  "/pakistan-fiscal-deficit": {
    reading: {
      higher: "The page shows the fiscal balance, where a negative number is a deficit. A higher (less negative) figure means a smaller deficit, so the government needs to borrow less. Check whether it comes from higher revenue or from spending cuts.",
      lower: "A lower (more negative) figure means a larger deficit: the government spent more than it raised by a wider margin and must borrow more, which adds to public debt.",
    },
  },

  // ── Growth and output ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  "/gdp-growth-pakistan": {
    reading: {
      higher: "A higher growth rate means total output expanded faster than in the earlier period, which generally supports incomes, jobs and tax revenue.",
      lower: "A lower growth rate means output expanded more slowly; a negative rate means it shrank. Compare with population growth, since slow growth can mean falling output per person.",
    },
  },
  "/pakistan-lsm-growth": {
    reading: {
      higher: "A higher growth rate means large-scale industrial output is expanding faster, or shrinking more slowly if the rate is still negative.",
      lower: "A lower growth rate means industrial output is expanding more slowly; a negative rate means it is below its level a year earlier.",
    },
    methodology: ["The Large-Scale Manufacturing (LSM) quantum index is published by the Pakistan Bureau of Statistics and carried by the State Bank of Pakistan's EasyData service. PEIC calculates year-on-year growth as (latest / same month last year − 1) × 100."],
    limitations: ["LSM covers large manufacturers only, not small-scale industry, agriculture or services.", "Monthly values are volatile and the latest month can be revised.", "The growth rate is PEIC's calculation from the published index, not a separately published official figure."],
  },
};

export function getIndicatorProfile(canonicalPath: string): IndicatorProfile | undefined {
  return INDICATOR_PROFILES[canonicalPath];
}
