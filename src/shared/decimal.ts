/**
 * Exact decimal arithmetic for every amount, price, quantity and weight in the module.
 *
 * Why not `number`? Binary floating point cannot represent most decimal fractions
 * (`0.1 + 0.2 !== 0.3`). A rebalance multiplies and sums many prices and quantities,
 * so float error would leak into cash balances and could make a plan spend a few
 * micro-cents it does not have. Financial code must be exact, so we use decimal.js.
 *
 * We clone the library with our own settings instead of mutating the global
 * `Decimal` config, so importing this module never changes the behaviour of other
 * code that also uses decimal.js.
 */
import { Decimal as DecimalJs } from 'decimal.js';

/**
 * 50 significant digits: far more than any real price × quantity needs, so
 * multiplications and sums are exact in practice; only divisions (weights, ideal
 * quantities) are ever rounded, and the algorithm never relies on a division being
 * exact. Ties round to even ("banker's rounding"), the usual choice in finance.
 */
export const Decimal = DecimalJs.clone({
  precision: 50,
  rounding: DecimalJs.ROUND_HALF_EVEN,
  toExpNeg: -30,
  toExpPos: 30,
});
export type Decimal = DecimalJs;

/** Anything that can be turned into a Decimal: `12`, `'12.50'`, `12n` or a Decimal. */
export type DecimalLike = DecimalJs.Value;

export const ZERO: Decimal = new Decimal(0);
export const ONE: Decimal = new Decimal(1);
export const HUNDRED: Decimal = new Decimal(100);

/**
 * A plain decimal literal: `12`, `-0.5`, `.5`, `5.`, `1e3`. decimal.js also reads
 * hex, binary and octal (`'0x10'` is 16), which no amount field or CSV import
 * means, so strings must match this first. The fraction needs its dot (as in
 * decimal.js's own check): with an optional dot, a long digit run could be split
 * between two digit groups in many ways, and rejecting it took quadratic time.
 */
const PLAIN_DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;

/**
 * Parses a value into a finite Decimal, or returns `undefined` when it is not a
 * number at all (`'abc'`, `NaN`, `Infinity`, `'0x10'`: strings must be plain
 * decimal literals). Callers turn `undefined` into the domain error that makes
 * sense for them (an invalid price, an invalid weight, …).
 */
export function parseDecimal(value: DecimalLike): Decimal | undefined {
  if (typeof value === 'number' && !Number.isFinite(value)) return undefined;
  if (typeof value === 'string' && !PLAIN_DECIMAL.test(value)) return undefined;
  try {
    const parsed = new Decimal(value);
    return parsed.isFinite() ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Sum of a list of decimals (zero for an empty list). */
export function sum(values: Iterable<Decimal>): Decimal {
  let total = ZERO;
  for (const value of values) total = total.plus(value);
  return total;
}
