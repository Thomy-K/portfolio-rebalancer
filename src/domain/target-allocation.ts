import { Decimal, ONE, sum } from '../shared/decimal.js';
import { InvalidAllocationError } from '../shared/errors.js';
import type { Stock } from './stock.js';
import { type Ticker, compareTickers } from './ticker.js';
import { Weight } from './weight.js';

const EQUAL_WEIGHT_DECIMALS = 20;

/** One line of the target allocation: "this stock should be this share of the portfolio". */
export interface AllocationTarget {
  readonly stock: Stock;
  readonly weight: Weight;
}

/**
 * The distribution the portfolio is aiming for, e.g. 40% META / 60% AAPL.
 *
 * Invariants, checked once at construction:
 * - each stock appears at most once;
 * - the weights add up to exactly 100% (exact decimal arithmetic, so
 *   33.33% + 33.33% + 33.34% passes and 0.1 + 0.2 + 0.7 does too).
 *
 * Weights are shares of the *whole* portfolio value, cash included: a 100%
 * allocation means "invest all the cash". A stock the portfolio holds but the
 * allocation does not mention has an implicit target of 0% (sell it all).
 */
export class TargetAllocation {
  private constructor(private readonly targetsByTicker: ReadonlyMap<Ticker, AllocationTarget>) {}

  static of(entries: Iterable<readonly [Stock, Weight]>): TargetAllocation {
    const targets = new Map<Ticker, AllocationTarget>();
    for (const [stock, weight] of entries) {
      if (targets.has(stock.ticker)) {
        throw new InvalidAllocationError(`${stock.ticker} appears more than once in the allocation`);
      }
      targets.set(stock.ticker, Object.freeze({ stock, weight }));
    }

    if (targets.size === 0) {
      throw new InvalidAllocationError('An allocation needs at least one stock');
    }

    const total = sum([...targets.values()].map((target) => target.weight.fraction));
    if (!total.equals(ONE)) {
      throw new InvalidAllocationError(
        `Allocation weights must add up to 100%, but they add up to ${total.times(100).toString()}%`,
      );
    }

    const sorted = [...targets.entries()].sort(([a], [b]) => compareTickers(a, b));
    return new TargetAllocation(new Map(sorted));
  }

  /**
   * Splits 100% evenly. When the split is not exact (three stocks → 33.33…%),
   * each share is cut at 20 decimal places and the last stock absorbs the
   * remainder, so the total stays exactly 100% with no rounding surprises.
   */
  static equalWeight(stocks: readonly Stock[]): TargetAllocation {
    if (stocks.length === 0) {
      throw new InvalidAllocationError('An allocation needs at least one stock');
    }
    const share = ONE.dividedBy(stocks.length).toDecimalPlaces(EQUAL_WEIGHT_DECIMALS, Decimal.ROUND_DOWN);
    const remainder = ONE.minus(share.times(stocks.length - 1));
    return TargetAllocation.of(
      stocks.map((stock, index) => [stock, Weight.fraction(index === stocks.length - 1 ? remainder : share)] as const),
    );
  }

  /** The target weight of a ticker; 0% when the allocation does not include it. */
  weightOf(ticker: Ticker): Weight {
    return this.targetsByTicker.get(ticker)?.weight ?? Weight.ZERO;
  }

  includes(ticker: Ticker): boolean {
    return this.targetsByTicker.has(ticker);
  }

  /** The targeted Stock with this ticker, if any. */
  stockOf(ticker: Ticker): Stock | undefined {
    return this.targetsByTicker.get(ticker)?.stock;
  }

  /** The targets, sorted by ticker. */
  get targets(): readonly AllocationTarget[] {
    return [...this.targetsByTicker.values()];
  }

  get size(): number {
    return this.targetsByTicker.size;
  }

  toString(): string {
    return this.targets.map(({ stock, weight }) => `${weight.toString()} ${stock.ticker}`).join(', ');
  }
}
