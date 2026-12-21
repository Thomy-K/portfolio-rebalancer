import { Decimal } from '../../../src/index.js';

/**
 * Last prices from Yahoo Finance's chart endpoint, reached through the dev and
 * preview server proxy (`vite.config.ts`). The endpoint is unofficial and free,
 * so every failure is expected and reported per symbol; the caller keeps the
 * old price and the plan keeps working.
 */
export type Quote =
  | { readonly ok: true; readonly price: string; readonly at: number }
  | { readonly ok: false; readonly message: string };

export interface QuoteOptions {
  readonly currency: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 8000;
const CONCURRENCY = 4;
/**
 * The endpoint returns binary floats (189.9499969482422). US stocks quote in
 * cents, and sub-dollar stocks in hundredths of a cent, so 4 decimals keep every
 * real price and drop the float noise.
 */
const PRICE_DECIMALS = 4;

export async function fetchQuote(ticker: string, options: QuoteOptions): Promise<Quote> {
  const { signal, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch } = options;
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
  let response: Response;
  try {
    response = await fetchImpl(`./quotes/${encodeURIComponent(ticker)}`, { signal: combined });
  } catch {
    if (signal?.aborted) return { ok: false, message: 'Cancelled' };
    if (timeout.aborted) return { ok: false, message: 'Price service took too long' };
    return { ok: false, message: 'Price service unreachable' };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, message: response.ok ? 'Unexpected answer from price service' : 'Price service unavailable' };
  }
  return parseChart(body, options.currency);
}

/** Reads `{ chart: { result: [{ meta: { regularMarketPrice, currency, regularMarketTime } }] } }`. */
export function parseChart(body: unknown, currency: string): Quote {
  const chart = field(body, 'chart');
  const meta = field(first(field(chart, 'result')), 'meta');
  if (meta === undefined) {
    return field(chart, 'error') === undefined
      ? { ok: false, message: 'Unexpected answer from price service' }
      : { ok: false, message: 'No price found for this symbol' };
  }
  const price = field(meta, 'regularMarketPrice');
  const quoted = field(meta, 'currency');
  const time = field(meta, 'regularMarketTime');
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return { ok: false, message: 'No price found for this symbol' };
  }
  if (quoted !== currency) {
    return { ok: false, message: `Quoted in ${typeof quoted === 'string' ? quoted : 'another currency'}, not ${currency}` };
  }
  const rounded = new Decimal(String(price)).toDecimalPlaces(PRICE_DECIMALS);
  if (rounded.isZero()) return { ok: false, message: 'No price found for this symbol' };
  const at = typeof time === 'number' && Number.isFinite(time) ? time * 1000 : Date.now();
  return { ok: true, price: rounded.toString(), at };
}

/** Fetches several symbols, a few at a time so the free endpoint does not rate-limit us. */
export async function fetchQuotes(tickers: readonly string[], options: QuoteOptions): Promise<Map<string, Quote>> {
  const unique = [...new Set(tickers)];
  const results = new Map<string, Quote>();
  let next = 0;
  const worker = async () => {
    while (next < unique.length) {
      const ticker = unique[next++];
      if (ticker === undefined) return;
      results.set(ticker, await fetchQuote(ticker, options));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, unique.length) }, worker));
  return results;
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && key in value ? (value as Record<string, unknown>)[key] : undefined;
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : undefined;
}
