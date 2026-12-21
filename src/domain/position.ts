import { Decimal, type DecimalLike, ZERO, parseDecimal } from '../shared/decimal.js';
import { InvalidPositionError } from '../shared/errors.js';
import type { Stock } from './stock.js';
import type { Ticker } from './ticker.js';

/**
 * How many shares of one stock the portfolio holds.
 *
 * Quantities are decimals because many brokers support fractional shares and
 * dividend reinvestment produces them. They can never be negative: this module
 * models long-only portfolios (no short selling).
 */
export class Position {
  private constructor(
    readonly stock: Stock,
    readonly quantity: Decimal,
  ) {}

  static of(stock: Stock, quantity: DecimalLike): Position {
    const parsed = parseDecimal(quantity);
    // `lessThan(0)`, not `isNegative()`: a computed `-0` is an empty position, not a short one.
    if (parsed === undefined || parsed.lessThan(0)) {
      throw new InvalidPositionError(
        `A position needs a non-negative quantity; got "${String(quantity)}" for ${stock.ticker}`,
      );
    }
    return new Position(stock, parsed.isZero() ? ZERO : parsed);
  }

  get ticker(): Ticker {
    return this.stock.ticker;
  }

  withQuantity(quantity: DecimalLike): Position {
    return Position.of(this.stock, quantity);
  }

  toString(): string {
    return `${this.quantity.toString()} ${this.ticker}`;
  }
}
