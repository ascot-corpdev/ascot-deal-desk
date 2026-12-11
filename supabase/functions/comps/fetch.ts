// Kensho requests shared by the valuation and league functions. Network only.
import type { Kensho } from "./kensho.ts";

type Ids = { data: Record<string, { company_id?: number; error?: string; company_name?: string; name?: string }> };
export type Found = { ticker: string; companyId: number; name: string };

/** Tickers -> Kensho company ids; tickers Kensho doesn't know go into errors. */
export async function resolveIds(k: Kensho, tickers: string[]): Promise<{ found: Found[]; errors: Record<string, string> }> {
  const ids = await k.call<Ids>("ids", { identifiers: tickers });
  const errors: Record<string, string> = {}, found: Found[] = [];
  for (const t of tickers) {
    const r = ids.data?.[t] ?? ids.data?.[t.toLowerCase()];
    if (r?.company_id) found.push({ ticker: t, companyId: r.company_id, name: r.company_name ?? r.name ?? t });
    else errors[t] = r?.error ?? "Not found in Kensho";
  }
  return { found, errors };
}
