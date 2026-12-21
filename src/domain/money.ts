import { Decimal, type DecimalLike, ZERO, parseDecimal } from '../shared/decimal.js';
import { CurrencyMismatchError, InvalidAmountError } from '../shared/errors.js';

/** ISO 4217 currency code, e.g. `USD`. Branded so only validated codes are accepted. */
export type Currency = string & { readonly __brand: 'Currency' };

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export function Currency(raw: string): Currency {
  const code = raw.trim().toUpperCase();
  if (!CURRENCY_PATTERN.test(code)) {
    throw new InvalidAmountError(`"${raw}" is not an ISO 4217 currency code`);
  }
  return code as Currency;
}

/**
 * An exact amount of money in one currency.
 *
 * Money is an immutable value object: every operation returns a new instance.
 * Mixing currencies is a bug, not a conversion, so it throws instead of guessing
 * an exchange rate (FX belongs to a dedicated service, not to arithmetic).
 *
 * Amounts may be negative (a difference between two amounts can be), and they
 * keep full precision: rounding to cents is a settlement concern of the broker,
 * not of the plan.
 */
export class Money {
  private constructor(
    readonly amount: Decimal,
    readonly currency: Currency,
  ) {}

  static of(amount: DecimalLike, currency: string | Currency): Money {
    const parsed = parseDecimal(amount);
    if (parsed === undefined) {
      throw new InvalidAmountError(`"${String(amount)}" is not a valid amount of money`);
    }
    // `-0` would print as "-0" and compare oddly; normalise it to plain zero.
    return new Money(parsed.isZero() ? ZERO : parsed, Currency(currency));
  }

  static zero(currency: string | Currency): Money {
    return Money.of(0, currency);
  }

  plus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount.plus(other.amount), this.currency);
  }

  minus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount.minus(other.amount), this.currency);
  }

  negated(): Money {
    return Money.of(this.amount.negated(), this.currency);
  }

  times(factor: DecimalLike): Money {
    const parsed = parseDecimal(factor);
    if (parsed === undefined) {
      throw new InvalidAmountError(`Cannot multiply money by "${String(factor)}"`);
    }
    return Money.of(this.amount.times(parsed), this.currency);
  }

  /** How many times `other` fits in this amount (e.g. a weight: value ÷ total). */
  ratioTo(other: Money): Decimal {
    this.assertSameCurrency(other);
    if (other.amount.isZero()) {
      throw new InvalidAmountError('Cannot compute a ratio to a zero amount');
    }
    return this.amount.dividedBy(other.amount);
  }

  compareTo(other: Money): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    return this.amount.comparedTo(other.amount) as -1 | 0 | 1;
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.amount.equals(other.amount);
  }

  isZero(): boolean {
    return this.amount.isZero();
  }

  isPositive(): boolean {
    return this.amount.greaterThan(0);
  }

  isNegative(): boolean {
    return this.amount.lessThan(0);
  }

  /** Human-readable form rounded for display only, e.g. `USD 1,234.50`. */
  format(decimals = 2): string {
    const [integer = '0', fraction] = this.amount.abs().toFixed(decimals).split('.');
    const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const sign = this.amount.isNegative() && !this.amount.toDecimalPlaces(decimals).isZero() ? '-' : '';
    return `${sign}${this.currency} ${grouped}${fraction === undefined ? '' : `.${fraction}`}`;
  }

  /** Full-precision form, e.g. `USD 1234.5`. */
  toString(): string {
    return `${this.currency} ${this.amount.toString()}`;
  }

  private assertSameCurrency(other: Money): void {
    if (other.currency !== this.currency) {
      throw new CurrencyMismatchError(
        `Cannot combine ${this.currency} with ${other.currency}; convert currencies before rebalancing`,
      );
    }
  }
}
