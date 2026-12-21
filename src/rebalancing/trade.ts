import type { Money } from '../domain/money.js';
import type { Stock } from '../domain/stock.js';
import type { Ticker } from '../domain/ticker.js';
import type { Decimal } from '../shared/decimal.js';
import { InvalidPlanError } from '../shared/errors.js';

export type TradeSide = 'BUY' | 'SELL';

/** One order of a rebalance plan: buy or sell a quantity of a stock at the snapshot price. */
export class Trade {
  private constructor(
    readonly side: TradeSide,
    readonly stock: Stock,
    readonly quantity: Decimal,
    readonly price: Money,
  ) {}

  static buy(stock: Stock, quantity: Decimal, price: Money): Trade {
    return Trade.create('BUY', stock, quantity, price);
  }

  static sell(stock: Stock, quantity: Decimal, price: Money): Trade {
    return Trade.create('SELL', stock, quantity, price);
  }

  private static create(side: TradeSide, stock: Stock, quantity: Decimal, price: Money): Trade {
    if (!quantity.isPositive() || quantity.isZero()) {
      throw new InvalidPlanError(`A trade needs a positive quantity, got ${quantity.toString()} ${stock.ticker}`);
    }
    if (!price.isPositive()) {
      throw new InvalidPlanError(`A trade needs a positive price, got ${price.toString()} for ${stock.ticker}`);
    }
    return new Trade(side, stock, quantity, price);
  }

  get ticker(): Ticker {
    return this.stock.ticker;
  }

  /** Cash this trade moves: what a buy costs or what a sell raises. */
  get notional(): Money {
    return this.price.times(this.quantity);
  }

  /** e.g. `SELL 3 META @ USD 500.00 = USD 1,500.00` */
  toString(): string {
    return `${this.side} ${this.quantity.toString()} ${this.ticker} @ ${this.price.format()} = ${this.notional.format()}`;
  }
}
