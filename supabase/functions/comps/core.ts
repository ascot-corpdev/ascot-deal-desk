// Helpers for reading Kensho (S&P Global) statements, shared by the valuation function. Pure functions, no I/O, so
// they can be tested. Response shapes follow Kensho's kfinance client (POST /statements/, GET /market_cap/).
// Insurers report on S&P's insurance template, so line items are matched by name with fallbacks.

export type LineItem = { name: string; value: string | number | null };
export type Period = { period_end_date: string; num_months: number; statements: { name: string; line_items: LineItem[] }[] };
export type StatementsResult = { currency: string | null; periods: Record<string, Period> };
type Shares = string | number | { value: string | number | null } | null | undefined;
export type MarketCaps = { currency?: string | null; market_caps: { date: string; market_cap: string | number | null; shares_outstanding?: Shares }[] };

export const num = (v: unknown) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));

export function itemsOf(p?: Period): Map<string, number | null> {
  const m = new Map<string, number | null>();
  for (const s of p?.statements ?? []) for (const li of s.line_items ?? []) if (!m.has(li.name)) m.set(li.name, num(li.value));
  return m;
}
export function pick(m: Map<string, number | null>, patterns: RegExp[]): number | null {
  for (const re of patterns) for (const [k, v] of m) if (re.test(k) && v !== null) return v;
  return null;
}
export const PREM = [/^Net Premiums Earned/i, /^Premiums Earned/i, /^Premiums and Annuity Revenues/i, /^Premiums\b/i];
export const NI = [/^Net Income - \(IS\)$/i, /^Net Income to Common Incl/i, /^Net Income$/i, /^Net Income to Company$/i];
// Underwriting expenses: total operating expenses (losses included, interest excluded) less non-insurance businesses
export const OPEX = [/^Total Operating Expenses/i];
export const NONINS = [/^Non-Insurance Activities Expenses/i];

/** Equity from a balance sheet: reported total equity, else assets - liabilities - minority interest. */
export function equityOf(bal: Map<string, number | null>): number | null {
  const eq = pick(bal, [/^Total Equity$/i, /^Total Common Equity$/i]);
  if (eq !== null) return eq;
  const assets = pick(bal, [/^Total Assets$/i]);
  const liabs = pick(bal, [/^Total Liabilities( - \(Template Specific\))?$/i]);
  const minority = pick(bal, [/^Minority Interest, Total/i, /^Minority Interest$/i]) ?? 0;
  return assets !== null && liabs !== null ? assets - liabs - minority : null;
}

/** Tickers as typed in the app: "WRB", "LSE:HSX". Anything else is refused before calling Kensho. */
export function cleanTickers(input: unknown): string[] | null {
  if (!Array.isArray(input)) return null;
  const out = [...new Set(input.map((t) => String(t).trim().toUpperCase()).filter(Boolean))];
  if (!out.length || out.length > 25 || out.some((t) => !/^[A-Z0-9][A-Z0-9:._-]{0,24}$/.test(t))) return null;
  return out;
}
