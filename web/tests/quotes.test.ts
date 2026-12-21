import { describe, expect, it, vi } from 'vitest';
import { fetchQuote, fetchQuotes, parseChart } from '../src/model/quotes.js';

const chart = (meta: Record<string, unknown>) => ({ chart: { result: [{ meta }], error: null } });
const USD = { currency: 'USD' };

describe('parseChart', () => {
  it('reads the last price and its market time, dropping float noise', () => {
    expect(parseChart(chart({ regularMarketPrice: 189.9499969482422, currency: 'USD', regularMarketTime: 1_700_000_000 }), 'USD')).toEqual({
      ok: true,
      price: '189.95',
      at: 1_700_000_000_000,
    });
  });

  it('keeps sub-dollar prices to a hundredth of a cent', () => {
    expect(parseChart(chart({ regularMarketPrice: 0.12340000569820404, currency: 'USD' }), 'USD')).toMatchObject({ price: '0.1234' });
  });

  it('refuses a price in another currency', () => {
    expect(parseChart(chart({ regularMarketPrice: 10, currency: 'EUR' }), 'USD')).toEqual({ ok: false, message: 'Quoted in EUR, not USD' });
  });

  it('reports an unknown symbol', () => {
    expect(parseChart({ chart: { result: null, error: { code: 'Not Found' } } }, 'USD')).toEqual({
      ok: false,
      message: 'No price found for this symbol',
    });
  });

  it.each([null, {}, { chart: {} }, chart({ regularMarketPrice: 'x', currency: 'USD' }), chart({ regularMarketPrice: 0, currency: 'USD' })])(
    'never trusts a malformed answer: %j',
    (body) => {
      expect(parseChart(body, 'USD').ok).toBe(false);
    },
  );
});

describe('fetchQuote', () => {
  it('asks the proxy for one encoded symbol', async () => {
    const fetchImpl = vi.fn(async () => Response.json(chart({ regularMarketPrice: 5, currency: 'USD' })));
    await fetchQuote('BRK-B', { ...USD, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith('./quotes/BRK-B', expect.anything());
  });

  it('turns network failures, timeouts and non-JSON errors into messages', async () => {
    const down = vi.fn(async () => Promise.reject(new TypeError('offline')));
    expect(await fetchQuote('A', { ...USD, fetchImpl: down })).toEqual({ ok: false, message: 'Price service unreachable' });

    const slow = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))),
    );
    expect(await fetchQuote('A', { ...USD, fetchImpl: slow, timeoutMs: 10 })).toEqual({ ok: false, message: 'Price service took too long' });

    const limited = vi.fn(async () => new Response('Too Many Requests', { status: 429 }));
    expect(await fetchQuote('A', { ...USD, fetchImpl: limited })).toEqual({ ok: false, message: 'Price service unavailable' });
  });
});

describe('fetchQuotes', () => {
  it('fetches each symbol once, at most four at a time', async () => {
    let inFlight = 0;
    let peak = 0;
    const fetchImpl = vi.fn(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return Response.json(chart({ regularMarketPrice: 1, currency: 'USD' }));
    });
    const tickers = ['A', 'B', 'C', 'D', 'E', 'F', 'A'];
    const quotes = await fetchQuotes(tickers, { ...USD, fetchImpl });
    expect(quotes.size).toBe(6);
    expect(fetchImpl).toHaveBeenCalledTimes(6);
    expect(peak).toBe(4);
  });
});
