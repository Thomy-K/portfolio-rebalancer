import { Decimal, type DecimalLike, HUNDRED, ONE, ZERO, parseDecimal } from '../shared/decimal.js';
import { InvalidWeightError } from '../shared/errors.js';

/**
 * A share of a whole, between 0% and 100% inclusive.
 *
 * Stored as an exact fraction (40% → 0.4). Two named constructors make the unit
 * explicit at every call site, because `Weight(40)` would be ambiguous:
 * is it 40% or 4000%?
 *
 *     Weight.percent(40)      // 40%
 *     Weight.fraction('0.4')  // 40%
 */
export class Weight {
  static readonly ZERO = new Weight(ZERO);
  static readonly FULL = new Weight(ONE);

  private constructor(readonly fraction: Decimal) {}

  static percent(value: DecimalLike): Weight {
    const parsed = parseDecimal(value);
    if (parsed === undefined) throw new InvalidWeightError(`"${String(value)}" is not a valid percentage`);
    return Weight.fromFraction(parsed.dividedBy(HUNDRED), `${String(value)}%`);
  }

  static fraction(value: DecimalLike): Weight {
    const parsed = parseDecimal(value);
    if (parsed === undefined) throw new InvalidWeightError(`"${String(value)}" is not a valid fraction`);
    return Weight.fromFraction(parsed, String(value));
  }

  private static fromFraction(fraction: Decimal, label: string): Weight {
    // `lessThan(0)`, not `isNegative()`: a computed `-0` is zero, not a negative weight.
    if (fraction.lessThan(0) || fraction.greaterThan(ONE)) {
      throw new InvalidWeightError(`A weight must be between 0% and 100%, got ${label}`);
    }
    return new Weight(fraction.isZero() ? ZERO : fraction);
  }

  get percent(): Decimal {
    return this.fraction.times(HUNDRED);
  }

  isZero(): boolean {
    return this.fraction.isZero();
  }

  equals(other: Weight): boolean {
    return this.fraction.equals(other.fraction);
  }

  /** Display form, e.g. `40%` or `33.33%`. */
  toString(decimals = 2): string {
    return `${this.percent.toDecimalPlaces(decimals).toString()}%`;
  }
}
