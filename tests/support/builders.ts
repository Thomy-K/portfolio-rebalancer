/**
 * Test helpers: a tiny DSL so each test reads like the scenario it describes.
 *
 *     const { portfolio } = scenario({
 *       cash: 1000,
 *       prices: { META: 500, AAPL: 200 },
 *       holdings: { META: 10 },
 *       targets: { META: 40, AAPL: 60 },
 *     });
 */
import {
  type DecimalLike,
  InMemoryPriceSource,
  Money,
  Portfolio,
  Position,
  type RebalancePlan,
  TargetAllocation,
  Weight,
} from '../../src/index.js';

export const usd = (amount: DecimalLike): Money => Money.of(amount, 'USD');

export interface ScenarioSpec {
  readonly cash?: DecimalLike;
  readonly prices: Readonly<Record<string, DecimalLike>>;
  readonly holdings?: Readonly<Record<string, DecimalLike>>;
  /** Target weights in percent. */
  readonly targets: Readonly<Record<string, DecimalLike>>;
}

export function scenario(spec: ScenarioSpec) {
  const market = new InMemoryPriceSource();
  for (const [ticker, price] of Object.entries(spec.prices)) market.setPrice(ticker, usd(price));

  const portfolio = Portfolio.create({
    currency: 'USD',
    cash: usd(spec.cash ?? 0),
    positions: Object.entries(spec.holdings ?? {}).map(([ticker, quantity]) => Position.of(market.stock(ticker), quantity)),
    allocation: TargetAllocation.of(
      Object.entries(spec.targets).map(([ticker, percent]) => [market.stock(ticker), Weight.percent(percent)] as const),
    ),
  });

  return { market, portfolio };
}

/** Plan as plain strings, e.g. `['SELL 13 META', 'BUY 50 AAPL']`: easy to assert and to read in a diff. */
export function describeTrades(plan: RebalancePlan): string[] {
  return plan.trades.map((trade) => `${trade.side} ${trade.quantity.toString()} ${trade.ticker}`);
}

/** Projected quantities as `{ TICKER: 'qty' }`. */
export function projectedQuantities(plan: RebalancePlan): Record<string, string> {
  return Object.fromEntries(plan.allocations.map((line) => [line.ticker, line.projectedQuantity.toString()]));
}
