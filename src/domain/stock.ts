import { PriceUnavailableError } from '../shared/errors.js';
import type { Money } from './money.js';
import { Ticker } from './ticker.js';

/**
 * What the portfolio needs to know about a stock: who it is and what it costs now.
 *
 * This is deliberately an interface (a "port"): the rebalancing engine does not
 * care whether prices come from a broker API, a websocket feed, a cache or a test
 * double. Anything with a ticker and a `currentPrice()` can be rebalanced.
 *
 * Stocks are identified by ticker: two Stock objects with the same ticker are the
 * same stock to the portfolio.
 */
export interface Stock {
  readonly ticker: Ticker;
  /** The last available price of one share. */
  currentPrice(): Money;
}

/** Where the last available price of a ticker comes from. */
export interface PriceSource {
  latestPrice(ticker: Ticker): Money | undefined;
}

/**
 * The default Stock: a ticker bound to a price source. `currentPrice()` always asks
 * the source, so it reflects the latest quote without the stock holding state.
 */
export class MarketStock implements Stock {
  constructor(
    readonly ticker: Ticker,
    private readonly prices: PriceSource,
  ) {}

  currentPrice(): Money {
    const price = this.prices.latestPrice(this.ticker);
    if (price === undefined) {
      throw new PriceUnavailableError(`No price available for ${this.ticker}`);
    }
    return price;
  }

  toString(): string {
    return this.ticker;
  }
}

/**
 * A simple in-memory price book, useful for tests, demos and as a cache adapter.
 *
 *     const market = new InMemoryPriceSource();
 *     market.setPrice('META', Money.of(500, 'USD'));
 *     const meta = market.stock('META');
 *     meta.currentPrice(); // USD 500
 */
export class InMemoryPriceSource implements PriceSource {
  private readonly prices = new Map<Ticker, Money>();

  setPrice(ticker: string | Ticker, price: Money): this {
    this.prices.set(Ticker(ticker), price);
    return this;
  }

  latestPrice(ticker: Ticker): Money | undefined {
    return this.prices.get(ticker);
  }

  /** A stock whose price is read from this source. */
  stock(ticker: string | Ticker): MarketStock {
    return new MarketStock(Ticker(ticker), this);
  }
}
