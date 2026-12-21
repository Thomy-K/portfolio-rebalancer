import type { RebalancePlan } from '../rebalancing/rebalance-plan.js';
import { type RebalanceOptions, resolveRebalanceOptions } from '../rebalancing/rebalance-options.js';
import type { RebalanceStrategy } from '../rebalancing/rebalance-strategy.js';
import { TargetWeightRebalancer } from '../rebalancing/target-weight-rebalancer.js';
import { type Decimal, ZERO } from '../shared/decimal.js';
import { CurrencyMismatchError, InvalidPlanError, InvalidPositionError } from '../shared/errors.js';
import { Currency, Money } from './money.js';
import { Position } from './position.js';
import type { TargetAllocation } from './target-allocation.js';
import { type Ticker, compareTickers } from './ticker.js';
import { PortfolioValuation } from './valuation.js';

export interface PortfolioProps {
  /** The currency the portfolio is valued in. Every price and the cash must use it. */
  readonly currency: string;
  /** The stocks held. At most one position per ticker. */
  readonly positions?: Iterable<Position>;
  /** Uninvested cash available to buy stocks. Defaults to zero. */
  readonly cash?: Money;
  /** The distribution the portfolio is aiming for. */
  readonly allocation: TargetAllocation;
}

const DEFAULT_STRATEGY: RebalanceStrategy = new TargetWeightRebalancer();

/**
 * A portfolio: the stocks it holds, its cash, and the allocation it aims for.
 *
 * It is the aggregate root of the module and it is immutable: `apply`,
 * `withAllocation` and `withCash` return a new Portfolio. That makes plans
 * reproducible (a plan always refers to the exact portfolio it came from) and
 * makes "what if" questions free: just build another portfolio.
 *
 *     const plan = portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES });
 *     plan.sells; plan.buys;               // what to do
 *     const after = portfolio.apply(plan); // the portfolio once it is done
 */
export class Portfolio {
  private constructor(
    readonly currency: Currency,
    private readonly positionsByTicker: ReadonlyMap<Ticker, Position>,
    readonly cash: Money,
    readonly allocation: TargetAllocation,
  ) {}

  static create({ currency, positions = [], cash, allocation }: PortfolioProps): Portfolio {
    const code = Currency(currency);
    const startingCash = cash ?? Money.zero(code);
    if (startingCash.currency !== code) {
      throw new CurrencyMismatchError(`The cash is in ${startingCash.currency} but the portfolio is in ${code}`);
    }
    if (startingCash.isNegative()) {
      throw new InvalidPositionError('Cash cannot be negative: margin accounts are out of scope');
    }

    const byTicker = new Map<Ticker, Position>();
    for (const position of positions) {
      if (byTicker.has(position.ticker)) {
        throw new InvalidPositionError(`${position.ticker} has more than one position; merge them first`);
      }
      if (!position.quantity.isZero()) byTicker.set(position.ticker, position);
    }

    return new Portfolio(code, sortByTicker(byTicker), startingCash, allocation);
  }

  /** The positions held, sorted by ticker. Empty positions are never listed. */
  get positions(): readonly Position[] {
    return [...this.positionsByTicker.values()];
  }

  /** Shares held of a ticker (zero when not held). */
  quantityOf(ticker: Ticker): Decimal {
    return this.positionsByTicker.get(ticker)?.quantity ?? ZERO;
  }

  /** Prices every stock once and reports values, weights and drift. */
  valuate(): PortfolioValuation {
    return PortfolioValuation.capture({
      currency: this.currency,
      cash: this.cash,
      positions: this.positions,
      allocation: this.allocation,
    });
  }

  /**
   * Which stocks to sell and which to buy to reach the target allocation.
   *
   * Pure: it reads current prices but places no orders and changes nothing.
   * Pass a different `strategy` to change *how* the plan is computed.
   */
  rebalance(options: RebalanceOptions = {}, strategy: RebalanceStrategy = DEFAULT_STRATEGY): RebalancePlan {
    const resolved = resolveRebalanceOptions(options, this.currency);
    return strategy.plan(this.valuate(), resolved);
  }

  /**
   * The portfolio after executing a plan at the plan's prices.
   * Refuses plans that do not fit this portfolio (computed for other holdings or
   * cash, selling shares it does not hold, spending cash it does not have, another
   * currency). Applying the same plan twice is refused too: the classic
   * double-submit of a trading app. Trades are matched to stocks by ticker: new
   * positions keep the Stock this portfolio already holds or targets, so a plan
   * or trade carrying a same-ticker Stock from another price source cannot
   * change where later valuations read prices.
   */
  apply(plan: RebalancePlan): Portfolio {
    if (plan.valuation.currency !== this.currency) {
      throw new CurrencyMismatchError(`The plan is in ${plan.valuation.currency} but the portfolio is in ${this.currency}`);
    }
    this.assertPlanIsCurrent(plan);

    const positions = new Map(this.positionsByTicker);
    let cash = this.cash;
    for (const trade of plan.trades) {
      const held = positions.get(trade.ticker)?.quantity ?? ZERO;
      const quantity = trade.side === 'BUY' ? held.plus(trade.quantity) : held.minus(trade.quantity);
      if (quantity.isNegative()) {
        throw new InvalidPlanError(`The plan sells ${trade.quantity.toString()} ${trade.ticker} but only ${held.toString()} are held`);
      }
      cash = trade.side === 'BUY' ? cash.minus(trade.notional) : cash.plus(trade.notional);
      const stock =
        positions.get(trade.ticker)?.stock ??
        this.allocation.stockOf(trade.ticker) ??
        plan.valuation.asset(trade.ticker)?.stock ??
        trade.stock;
      if (quantity.isZero()) positions.delete(trade.ticker);
      else positions.set(trade.ticker, Position.of(stock, quantity));
    }
    if (cash.isNegative()) {
      throw new InvalidPlanError(`The plan needs ${cash.negated().format()} more cash than the portfolio has`);
    }

    return Portfolio.create({ currency: this.currency, positions: positions.values(), cash, allocation: this.allocation });
  }

  /**
   * A plan is only valid for the holdings and cash it was computed from. Prices
   * are not compared: a plan executes at its own snapshot prices by design.
   */
  private assertPlanIsCurrent(plan: RebalancePlan): void {
    const { valuation } = plan;
    const isCurrent =
      valuation.cash.equals(this.cash) &&
      valuation.assets.every((asset) => asset.quantity.equals(this.quantityOf(asset.ticker))) &&
      this.positions.every((position) => valuation.asset(position.ticker) !== undefined);
    if (!isCurrent) {
      throw new InvalidPlanError('The plan was computed for a different portfolio state; rebalance again');
    }
  }

  withAllocation(allocation: TargetAllocation): Portfolio {
    return new Portfolio(this.currency, this.positionsByTicker, this.cash, allocation);
  }

  withCash(cash: Money): Portfolio {
    return Portfolio.create({ currency: this.currency, positions: this.positions, cash, allocation: this.allocation });
  }
}

function sortByTicker(positions: ReadonlyMap<Ticker, Position>): ReadonlyMap<Ticker, Position> {
  return new Map([...positions.entries()].sort(([a], [b]) => compareTickers(a, b)));
}

