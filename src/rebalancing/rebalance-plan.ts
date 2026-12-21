import { Money } from '../domain/money.js';
import type { Stock } from '../domain/stock.js';
import { type Ticker, compareTickers } from '../domain/ticker.js';
import type { PortfolioValuation } from '../domain/valuation.js';
import type { Weight } from '../domain/weight.js';
import { Decimal, ZERO } from '../shared/decimal.js';
import { InvalidPlanError } from '../shared/errors.js';
import type { Trade } from './trade.js';

/**
 * Why a plan has (or has no) trades:
 * - `REBALANCE`: trades are needed to move toward the target allocation.
 * - `BALANCED`: the portfolio is already on target, or as close as lot sizes allow.
 * - `WITHIN_TOLERANCE`: off target, but by no more than the drift tolerance; not worth trading.
 * - `BELOW_MINIMUM_TRADE`: off target, but every trade that would help is smaller than
 *   the minimum trade value. Kept apart from `BALANCED` so an app never shows
 *   "balanced" to a user whose cash sits idle only because the trades are too small.
 * - `EMPTY_PORTFOLIO`: the portfolio is worth nothing, so there is nothing to distribute.
 */
export type RebalanceStatus =
  | 'REBALANCE'
  | 'BALANCED'
  | 'WITHIN_TOLERANCE'
  | 'BELOW_MINIMUM_TRADE'
  | 'EMPTY_PORTFOLIO';

/** Before / target / after for one stock: the table a user wants to look at. */
export interface PlannedAllocation {
  readonly stock: Stock;
  readonly ticker: Ticker;
  readonly price: Money;
  readonly currentQuantity: Decimal;
  readonly projectedQuantity: Decimal;
  readonly currentWeight: Decimal;
  readonly projectedWeight: Decimal;
  readonly targetWeight: Weight;
}

/**
 * The answer to "what should I sell and what should I buy?".
 *
 * A plan is pure data: it never touches a broker. Trades are ordered sells
 * first, then buys (sells raise the cash the buys spend), each group by ticker,
 * so the same portfolio always yields the same plan.
 */
export class RebalancePlan {
  readonly trades: readonly Trade[];
  readonly allocations: readonly PlannedAllocation[];
  readonly cashAfter: Money;

  private constructor(
    readonly status: RebalanceStatus,
    readonly valuation: PortfolioValuation,
    trades: readonly Trade[],
  ) {
    assertTradesFit(status, valuation, trades);
    this.trades = Object.freeze([...trades].sort(executionOrder));
    this.cashAfter = this.trades.reduce(
      (cash, trade) => (trade.side === 'SELL' ? cash.plus(trade.notional) : cash.minus(trade.notional)),
      valuation.cash,
    );
    if (this.cashAfter.isNegative()) {
      throw new InvalidPlanError(`The plan spends more cash than it has (${this.cashAfter.format()})`);
    }
    this.allocations = Object.freeze(this.projectAllocations());
  }

  static of(status: RebalanceStatus, valuation: PortfolioValuation, trades: readonly Trade[] = []): RebalancePlan {
    return new RebalancePlan(status, valuation, trades);
  }

  get sells(): readonly Trade[] {
    return this.trades.filter((trade) => trade.side === 'SELL');
  }

  get buys(): readonly Trade[] {
    return this.trades.filter((trade) => trade.side === 'BUY');
  }

  get requiresTrading(): boolean {
    return this.trades.length > 0;
  }

  get cashBefore(): Money {
    return this.valuation.cash;
  }

  get totalValue(): Money {
    return this.valuation.totalValue;
  }

  /** Total value traded (buys + sells): a proxy for fees and market impact. */
  get turnover(): Money {
    return this.trades.reduce((total, trade) => total.plus(trade.notional), Money.zero(this.valuation.currency));
  }

  /** Share of the portfolio left in cash once the plan is executed. */
  get projectedCashWeight(): Decimal {
    return this.totalValue.isZero() ? ZERO : this.cashAfter.ratioTo(this.totalValue);
  }

  /** The worst distance from target after the plan, cash included (compare with `valuation.maxAbsoluteDrift()`). */
  get projectedMaxDrift(): Decimal {
    return Decimal.max(
      this.projectedCashWeight,
      ...this.allocations.map((line) => line.projectedWeight.minus(line.targetWeight.fraction).abs()),
    );
  }

  toString(): string {
    if (!this.requiresTrading) return `No trades (${this.status})`;
    return this.trades.map((trade) => trade.toString()).join('\n');
  }

  private projectAllocations(): PlannedAllocation[] {
    const change = new Map<Ticker, Decimal>();
    for (const trade of this.trades) {
      const signed = trade.side === 'BUY' ? trade.quantity : trade.quantity.negated();
      change.set(trade.ticker, (change.get(trade.ticker) ?? ZERO).plus(signed));
    }

    return this.valuation.assets.map((asset) => {
      const projectedQuantity = asset.quantity.plus(change.get(asset.ticker) ?? ZERO);
      const projectedValue = asset.price.times(projectedQuantity);
      return Object.freeze({
        stock: asset.stock,
        ticker: asset.ticker,
        price: asset.price,
        currentQuantity: asset.quantity,
        projectedQuantity,
        currentWeight: asset.currentWeight,
        projectedWeight: this.totalValue.isZero() ? ZERO : projectedValue.ratioTo(this.totalValue),
        targetWeight: asset.targetWeight,
      });
    });
  }
}

/**
 * `RebalancePlan.of` is how every strategy, custom ones included, returns its
 * answer, so this is where a buggy strategy is stopped before `Portfolio.apply`
 * could execute it: a trade at a made-up price or of an unpriced stock would
 * create value out of nothing. Each trade must be priced by the valuation, at
 * most one per stock (long-only, one direction), and never sell more than is held.
 */
function assertTradesFit(status: RebalanceStatus, valuation: PortfolioValuation, trades: readonly Trade[]): void {
  if ((status === 'REBALANCE') !== (trades.length > 0)) {
    throw new InvalidPlanError(`A ${status} plan cannot have ${trades.length} trades: only REBALANCE plans trade`);
  }
  const seen = new Set<Ticker>();
  for (const trade of trades) {
    const asset = valuation.asset(trade.ticker);
    if (asset === undefined) {
      throw new InvalidPlanError(`The plan trades ${trade.ticker}, which the valuation did not price`);
    }
    if (seen.has(trade.ticker)) {
      throw new InvalidPlanError(`The plan trades ${trade.ticker} more than once`);
    }
    seen.add(trade.ticker);
    if (!trade.price.equals(asset.price)) {
      throw new InvalidPlanError(
        `The plan trades ${trade.ticker} at ${trade.price.format()} but the valuation priced it at ${asset.price.format()}`,
      );
    }
    if (trade.side === 'SELL' && trade.quantity.greaterThan(asset.quantity)) {
      throw new InvalidPlanError(
        `The plan sells ${trade.quantity.toString()} ${trade.ticker} but only ${asset.quantity.toString()} are held`,
      );
    }
  }
}

function executionOrder(a: Trade, b: Trade): number {
  if (a.side !== b.side) return a.side === 'SELL' ? -1 : 1;
  return compareTickers(a.ticker, b.ticker);
}
