import { InvalidTickerError } from '../shared/errors.js';

/**
 * A stock symbol such as `META`, `AAPL`, `BRK.B` or `0700` (Hong Kong).
 *
 * It is a *branded string*: at runtime it is a plain string (cheap, usable as a
 * Map key, compared with `===`), but the type system only accepts strings that
 * went through {@link Ticker}, so an unvalidated `'meta '` can never reach the
 * portfolio by accident.
 */
export type Ticker = string & { readonly __brand: 'Ticker' };

const TICKER_PATTERN = /^[A-Z0-9]+(?:[.\-/][A-Z0-9]+)*$/;
const MAX_TICKER_LENGTH = 15;

/** Validates and normalises a symbol: trims it and upper-cases it (`' meta'` → `META`). */
export function Ticker(raw: string): Ticker {
  const symbol = raw.trim().toUpperCase();
  if (symbol.length === 0 || symbol.length > MAX_TICKER_LENGTH || !TICKER_PATTERN.test(symbol)) {
    throw new InvalidTickerError(`"${raw}" is not a valid ticker symbol`);
  }
  return symbol as Ticker;
}

/** Sorts tickers alphabetically, so every report and plan has a stable, predictable order. */
export function compareTickers(a: Ticker, b: Ticker): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
