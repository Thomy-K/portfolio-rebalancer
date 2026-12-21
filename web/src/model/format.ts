import type { Decimal } from '../../../src/index.js';

/**
 * Display formatting. Values are passed to Intl as decimal strings, never as
 * JS numbers, so what is shown is the exact value rounded once for display.
 */
const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const priceFormat = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
// Exact: a full exit can sell any held quantity, so never round an order.
const quantityFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 });
const percentFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Numeric = `${number}`;
const exact = (value: Decimal) => value.toFixed() as Numeric;

export const money = (value: Decimal): string => moneyFormat.format(exact(value));
export const price = (value: Decimal): string => priceFormat.format(exact(value));
export const quantity = (value: Decimal): string => quantityFormat.format(exact(value));

/** A fraction as a percent: 0.4 → "40.00%". */
export const percent = (fraction: Decimal): string => `${percentFormat.format(exact(fraction.times(100).toDecimalPlaces(2)))}%`;

/** An unsigned distance in percentage points: 0.024 → "2.40". */
export const points = (fraction: Decimal): string => percentFormat.format(exact(fraction.times(100).toDecimalPlaces(2)));

/** A signed distance in percentage points: 0.024 → "+2.40", −0.01 → "−1.00". */
export function drift(fraction: Decimal): string {
  const points = fraction.times(100).toDecimalPlaces(2);
  const text = percentFormat.format(exact(points.abs()));
  if (points.isZero()) return text;
  return `${points.isNegative() ? '\u2212' : '+'}${text}`;
}

/** When a market price is from: "14:32" today, otherwise "Dec 18". */
export function asOf(at: number, now: number): string {
  const date = new Date(at);
  return date.toDateString() === new Date(now).toDateString()
    ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "just now", "4 min ago", "3 h ago", or a date. */
export function age(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
