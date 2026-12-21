import { type Dispatch, useCallback, useEffect, useRef, useState } from 'react';
import { Ticker } from '../../src/index.js';
import { CURRENCY } from './model/compute.js';
import type { PortfolioDraft } from './model/draft.js';
import { type Quote, fetchQuotes } from './model/quotes.js';
import type { Action } from './model/store.js';

export type PriceStatus = { readonly state: 'loading' } | { readonly state: 'error'; readonly message: string };

export interface Prices {
  /** Per normalized ticker: loading, or why the last fetch failed. Absent means fine. */
  readonly status: ReadonlyMap<string, PriceStatus>;
  readonly refreshing: boolean;
  readonly lastRefresh: number | null;
  /** Fetches the given tickers, or every valid ticker in the portfolio. */
  readonly refresh: (tickers?: readonly string[]) => void;
  /** Forgets a ticker's fetch status, e.g. once the user types its price. */
  readonly clear: (ticker: string) => void;
}

export function usePrices(draft: PortfolioDraft, dispatch: Dispatch<Action>): Prices {
  const [status, setStatus] = useState<ReadonlyMap<string, PriceStatus>>(new Map());
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<number | null>(null);
  const draftRef = useRef(draft);
  const fullRefresh = useRef<AbortController | null>(null);
  // The latest request per ticker: an older answer never overwrites a newer one's status.
  const latest = useRef(new Map<string, number>());
  const requests = useRef(0);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const run = useCallback(
    async (tickers: readonly string[] | undefined, controller: AbortController) => {
      const rows = draftRef.current.rows;
      const wanted = new Set((tickers ?? rows.map((row) => row.ticker)).flatMap((raw) => normalize(raw) ?? []));
      if (wanted.size === 0) return;

      const priceAtRequest = new Map(
        rows.filter((row) => wanted.has(normalize(row.ticker) ?? '')).map((row) => [row.id, row.price] as const),
      );
      const request = ++requests.current;
      for (const ticker of wanted) latest.current.set(ticker, request);
      setStatus((current) => withEntries(current, [...wanted].map((ticker) => [ticker, { state: 'loading' }])));

      let quotes: Map<string, Quote>;
      try {
        quotes = await fetchQuotes([...wanted], { currency: CURRENCY, signal: controller.signal });
      } catch {
        // fetchQuote reports failures as values; this only guards against the unexpected.
        quotes = new Map([...wanted].map((ticker) => [ticker, { ok: false, message: 'Price service unavailable' }]));
      }
      const mine = [...wanted].filter((ticker) => latest.current.get(ticker) === request);
      if (controller.signal.aborted) {
        setStatus((current) => withEntries(current, mine.map((ticker) => [ticker, undefined])));
        return;
      }
      dispatch({ type: 'prices', quotes, priceAtRequest });
      setStatus((current) =>
        withEntries(
          current,
          mine.map((ticker) => {
            const quote = quotes.get(ticker);
            return [ticker, quote === undefined || quote.ok ? undefined : { state: 'error', message: quote.message }];
          }),
        ),
      );
      if ([...quotes.values()].some((quote) => quote.ok)) setLastRefresh(Date.now());
    },
    [dispatch],
  );

  const refresh = useCallback(
    (tickers?: readonly string[]) => {
      if (tickers !== undefined) {
        void run(tickers, new AbortController());
        return;
      }
      fullRefresh.current?.abort();
      const controller = new AbortController();
      fullRefresh.current = controller;
      setRefreshing(true);
      void run(undefined, controller).finally(() => {
        if (fullRefresh.current === controller) setRefreshing(false);
      });
    },
    [run],
  );

  const clear = useCallback((ticker: string) => {
    latest.current.delete(ticker); // an answer still in flight no longer sets this ticker's status
    setStatus((current) => (current.has(ticker) ? withEntries(current, [[ticker, undefined]]) : current));
  }, []);

  // On load, bring live prices up to date; typed prices stay as typed.
  useEffect(() => {
    const live = draftRef.current.rows.filter((row) => row.priceSource === 'live').map((row) => row.ticker);
    if (live.length === 0) return;
    const controller = new AbortController();
    void run(live, controller);
    return () => controller.abort();
  }, [run]);

  useEffect(() => () => fullRefresh.current?.abort(), []);

  return { status, refreshing, lastRefresh, refresh, clear };
}

export function normalize(raw: string): string | undefined {
  try {
    return Ticker(raw);
  } catch {
    return undefined;
  }
}

function withEntries(
  current: ReadonlyMap<string, PriceStatus>,
  entries: ReadonlyArray<readonly [string, PriceStatus | undefined]>,
): ReadonlyMap<string, PriceStatus> {
  const next = new Map(current);
  for (const [ticker, value] of entries) {
    if (value === undefined) next.delete(ticker);
    else next.set(ticker, value);
  }
  return next;
}
