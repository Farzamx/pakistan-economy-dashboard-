// PEIC's product scope excludes the stock market (removed 28 Nov 2026; docs/stock-market-feature-removal-report.md).
//
// PEIC covers Pakistan's economy: macroeconomic indicators, prices, the rupee and other currencies, commodities, interest rates, public finances and
// the economic calendar. It does not show, fetch, store or search stock prices, stock indices (KSE-100, KMI-30, the All-Share index), the Pakistan Stock
// Exchange, or any proxy for them such as the US-listed Pakistan ETF (NYSE: PAK).
//
// The assistant uses this to answer a stock-market question with a fixed scope message instead of searching the web or calling a model, so it can
// never present a market quote or an index proxy. Nothing here fetches anything.

/** Patterns that identify a question about the stock market. Narrow on purpose: "market", "index" or "price" alone are economic words too. */
const STOCK_MARKET_PATTERNS: RegExp[] = [
  /\bpsx\b/,
  /\bkse\s*-?\s*(100|30|all)\b/,
  /\bkse\b/,
  /\bkmi\s*-?\s*30\b/,
  /\bkarachi stock\b/,
  /\bpakistan stock exchange\b/,
  /\bstock\s*-?\s*(market|markets|exchange|exchanges|index|indices|price|prices|broker|brokers|trading)\b/,
  /\bshare\s*-?\s*(market|markets|price|prices)\b/,
  /\bequit(y|ies)\s*-?\s*(market|markets|index|indices)\b/,
  /\bstocks? today\b/,
  /\bnyse\s*:?\s*pak\b/,
  /\bpak\s+etf\b/,
  /\bpakistan\s+etf\b/,
  /\bmsci pakistan\b/,
];

/** True when a message asks about the stock market (any capitalisation or spacing). */
export function isStockMarketQuery(message: string): boolean {
  const q = message.toLowerCase().replace(/\s+/g, " ");
  return STOCK_MARKET_PATTERNS.some((p) => p.test(q));
}

/** Stock-exchange names and indices from outside Pakistan, which only ever appear in headlines about share trading. */
const GLOBAL_STOCK_INDEX_PATTERNS: RegExp[] = [/\bwall street\b/, /\bnasdaq\b/, /\bdow jones\b/, /\bs&p 500\b/, /\bnikkei\b/, /\bsensex\b/, /\bnifty\b/, /\bftse\b/];

/** True for a news headline about the stock market (Pakistan's or another country's). PEIC shows no such headlines. */
export function isStockMarketHeadline(title: string): boolean {
  if (isStockMarketQuery(title)) return true;
  const t = title.toLowerCase();
  return GLOBAL_STOCK_INDEX_PATTERNS.some((p) => p.test(t));
}

/** The assistant's reply to a stock-market question. It names what PEIC does cover and links nowhere. */
export const STOCK_MARKET_OUT_OF_SCOPE_REPLY =
  "PEIC doesn't cover the stock market, so I can't help with share prices, stock indices such as the KSE-100, or the Pakistan Stock Exchange. " +
  "I can help with Pakistan's economy instead: inflation, interest rates, the rupee and other currencies, reserves, trade, GDP, public finances, " +
  "commodities such as gold and oil, and the economic calendar.";
