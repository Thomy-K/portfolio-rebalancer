import { Decimal, ZERO, sum } from '../shared/decimal.js';
import {
  CurrencyMismatchError,
  InvalidPositionError,
  InvalidPriceError,
  PortfolioError,
  PriceUnavailableError,
} from '../shared/errors.js';
import { type Currency, Money } from './money.js';
import type { Position } from './position.js';
import type { Stock } from './stock.js';
import type { TargetAllocation } from './target-allocation.js';
import { type Ticker, compareTickers } from './ticker.js';
import type { Weight } from './weight.js';

/** One stock of the portfolio, priced at a single moment. */
export interface AssetValuation {
  readonly stock: Stock;
  readonly ticker: Ticker;
  readonly quantity: Decimal;
  readonly price: Money;
  readonly marketValue: Money;
  /** Share of the total portfolio value held in this stock right now (0.4 = 40%). */
  readonly currentWeight: Decimal;
  readonly targetWeight: Weight;
  /** `currentWeight − targetWeight`: positive means overweight, negative underweight. */
  readonly drift: Decimal;
}

interface ValuationInput {
  readonly currency: Currency;
  readonly cash: Money;
  readonly positions: Iterable<Position>;
  readonly allocation: TargetAllocation;
}

/**
 * A snapshot of the portfolio at one set of prices.
 *
 * Why a snapshot? `currentPrice()` returns the *last available* price, which may
 * change between two calls. If the rebalancer asked for prices while it was
 * computing, the plan could mix two different market states and stop adding up.
 * So every price is read exactly once, here, and everything downstream works on
 * this frozen picture.
 *
 * The snapshot covers every stock that is either held or targeted: a stock you
 * hold but no longer want must be sold, and a stock you want but do not hold
 * yet must be bought, so both need a price.
 */
export class PortfolioValuation {
  private readonly assetsByTicker: ReadonlyMap<Ticker, AssetValuation>;

  private constructor(
    readonly currency: Currency,
    readonly cash: Money,
    readonly totalValue: Money,
    readonly assets: readonly AssetValuation[],
  ) {
    this.assetsByTicker = new Map(assets.map((asset) => [asset.ticker, asset]));
  }

  /**
   * Public so a custom strategy can be tested without a Portfolio, so it checks
   * the same rules `Portfolio.create` does: cash in the portfolio currency, never
   * negative, and at most one position per ticker.
   */
  static capture({ currency, cash, positions, allocation }: ValuationInput): PortfolioValuation {
    if (cash.currency !== currency) {
      throw new CurrencyMismatchError(`The cash is in ${cash.currency} but the portfolio is in ${currency}`);
    }
    if (cash.isNegative()) {
      throw new InvalidPositionError('Cash cannot be negative: margin accounts are out of scope');
    }
    const quantities = new Map<Ticker, { stock: Stock; quantity: Decimal }>();
    for (const position of positions) {
      if (quantities.has(position.ticker)) {
        throw new InvalidPositionError(`${position.ticker} has more than one position; merge them first`);
      }
      quantities.set(position.ticker, { stock: position.stock, quantity: position.quantity });
    }
    for (const { stock } of allocation.targets) {
      if (!quantities.has(stock.ticker)) quantities.set(stock.ticker, { stock, quantity: ZERO });
    }

    const priced = [...quantities.values()]
      .sort((a, b) => compareTickers(a.stock.ticker, b.stock.ticker))
      .map(({ stock, quantity }) => {
        const price = readPrice(stock, currency);
        return { stock, quantity, price, marketValue: price.times(quantity) };
      });

    const totalValue = cash.plus(Money.of(sum(priced.map((asset) => asset.marketValue.amount)), currency));
    const weightOf = (value: Money): Decimal => (totalValue.isZero() ? ZERO : value.ratioTo(totalValue));

    const assets = priced.map(({ stock, quantity, price, marketValue }): AssetValuation => {
      const currentWeight = weightOf(marketValue);
      const targetWeight = allocation.weightOf(stock.ticker);
      return Object.freeze({
        stock,
        ticker: stock.ticker,
        quantity,
        price,
        marketValue,
        currentWeight,
        targetWeight,
        drift: currentWeight.minus(targetWeight.fraction),
      });
    });

    return new PortfolioValuation(currency, cash, totalValue, Object.freeze(assets));
  }

  /** Total value held in stocks (everything but cash). */
  get investedValue(): Money {
    return this.totalValue.minus(this.cash);
  }

  /** Share of the portfolio sitting in cash. Its target is always 0%. */
  get cashWeight(): Decimal {
    return this.totalValue.isZero() ? ZERO : this.cash.ratioTo(this.totalValue);
  }

  /** A portfolio worth nothing has nothing to rebalance. */
  isEmpty(): boolean {
    return this.totalValue.isZero();
  }

  asset(ticker: Ticker): AssetValuation | undefined {
    return this.assetsByTicker.get(ticker);
  }

  /**
   * The largest distance from target of any stock, or of cash, in fraction points.
   * Uninvested cash counts as drift: money waiting to be invested is off-target too.
   */
  maxAbsoluteDrift(): Decimal {
    return Decimal.max(this.cashWeight, ...this.assets.map((asset) => asset.drift.abs()));
  }
}

/**
 * Reads a price once and checks it is usable. A custom Stock implementation could
 * return anything, so the boundary is validated here and never again.
 */
function readPrice(stock: Stock, currency: Currency): Money {
  let price: Money;
  try {
    price = stock.currentPrice();
  } catch (error) {
    if (error instanceof PortfolioError) throw error;
    throw new PriceUnavailableError(`Could not read the price of ${stock.ticker}`, { cause: error });
  }
  if (!(price instanceof Money)) {
    throw new InvalidPriceError(`The price of ${stock.ticker} is not a Money value`);
  }
  if (price.currency !== currency) {
    throw new CurrencyMismatchError(
      `${stock.ticker} is priced in ${price.currency} but the portfolio is in ${currency}`,
    );
  }
  if (!price.isPositive()) {
    throw new InvalidPriceError(`The price of ${stock.ticker} must be positive, got ${price.toString()}`);
  }
  return price;
}
