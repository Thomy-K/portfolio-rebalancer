/**
 * Property-based tests: instead of a few hand-picked examples, fast-check
 * generates hundreds of random portfolios per run, thousands with
 * `PROPERTY_RUNS` (odd prices, fractional holdings, unwanted stocks, cash, any
 * lot size) and checks rules that must hold for every one of them. When a rule breaks, fast-check shrinks the input to the
 * smallest portfolio that still breaks it.
 *
 * Every test awaits `fc.assert`: in fast-check 5 it returns a promise even for a
 * synchronous property, and an unawaited failure surfaces only as an unhandled
 * rejection while the test itself reports green.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  Decimal,
  type DecimalLike,
  InMemoryPriceSource,
  Money,
  Portfolio,
  Position,
  type RebalanceOptions,
  type RebalancePlan,
  TargetAllocation,
  Weight,
} from '../../src/index.js';

const RUNS = { numRuns: Number(process.env.PROPERTY_RUNS ?? 400) };
const TICKERS = ['AAPL', 'BRK.B', 'META', 'MSFT', 'NVDA', 'TSLA'] as const;
const usd = (amount: DecimalLike) => Money.of(amount, 'USD');

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/** A price between 0.01 and 100,000.00. */
const price = fc.integer({ min: 1, max: 10_000_000 }).map((cents) => new Decimal(cents).dividedBy(100));

/** A holding: often whole, sometimes fractional (6 decimals), sometimes none. */
const quantity = fc.oneof(
  fc.constant(new Decimal(0)),
  fc.integer({ min: 0, max: 5_000 }).map((n) => new Decimal(n)),
  fc.integer({ min: 0, max: 5_000_000_000 }).map((n) => new Decimal(n).dividedBy(1_000_000)),
);

/** Basis points that add up to exactly 10,000 (100%), so the allocation is always valid. */
const basisPoints = (count: number) =>
  fc.array(fc.integer({ min: 0, max: 1_000 }), { minLength: count, maxLength: count }).map((raw) => {
    const total = raw.reduce((a, b) => a + b, 0) || 1;
    const points = raw.map((value) => Math.floor((value * 10_000) / total));
    points[points.length - 1]! += 10_000 - points.reduce((a, b) => a + b, 0);
    return points;
  });

const lotSize = fc.constantFrom('1', '0.000001', '0.001', '0.5', '10', '100');

interface Market {
  readonly portfolio: Portfolio;
  readonly options: RebalanceOptions;
}

interface MarketInput {
  readonly tickers: readonly string[];
  readonly prices: readonly Decimal[];
  readonly holdings: readonly Decimal[];
  readonly targetedCount: number;
  readonly cashCents: number;
  readonly lotSize: string;
}

/** Turns raw generated numbers into a valid portfolio (allocation summing to 100%). */
const toMarket = (input: fc.Arbitrary<MarketInput>): fc.Arbitrary<Market> =>
  input
    .chain((raw) =>
      basisPoints(Math.min(raw.targetedCount, raw.tickers.length)).map((points) => ({ ...raw, points })),
    )
    .map(({ tickers, prices, holdings, cashCents, lotSize, points }) => {
      const source = new InMemoryPriceSource();
      tickers.forEach((ticker, index) => source.setPrice(ticker, usd(prices[index]!)));
      const stocks = tickers.map((ticker) => source.stock(ticker));

      return {
        portfolio: Portfolio.create({
          currency: 'USD',
          cash: usd(new Decimal(cashCents).dividedBy(100)),
          positions: stocks.map((stock, index) => Position.of(stock, holdings[index]!)),
          allocation: TargetAllocation.of(
            points.map((bp, index) => [stocks[index]!, Weight.fraction(new Decimal(bp).dividedBy(10_000))] as const),
          ),
        }),
        options: { lotSize },
      };
    });

const market: fc.Arbitrary<Market> = toMarket(
  fc.record({
    tickers: fc.subarray([...TICKERS], { minLength: 1 }),
    prices: fc.array(price, { minLength: TICKERS.length, maxLength: TICKERS.length }),
    holdings: fc.array(quantity, { minLength: TICKERS.length, maxLength: TICKERS.length }),
    targetedCount: fc.integer({ min: 1, max: TICKERS.length }),
    cashCents: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 100_000_000 })),
    lotSize,
  }),
);

/**
 * Small portfolios holding odd lots (13 shares with board lots of 10, 5.5 shares
 * with whole-share lots), the leftovers of dividend reinvestment or a 3-for-2
 * split. The random `market` above almost never lands here, yet this is where a
 * plan can slip into an order a whole-share or board-lot broker would reject.
 */
const oddLotHolding = fc
  .tuple(fc.integer({ min: 0, max: 40 }), fc.constantFrom('0', '0.25', '0.5', '0.75'))
  .map(([whole, fraction]) => new Decimal(whole).plus(fraction));

const oddLotMarket: fc.Arbitrary<Market> = toMarket(
  fc.record({
    tickers: fc.subarray([...TICKERS], { minLength: 2, maxLength: 4 }),
    prices: fc.array(fc.integer({ min: 1, max: 1_000 }).map((n) => new Decimal(n)), {
      minLength: TICKERS.length,
      maxLength: TICKERS.length,
    }),
    holdings: fc.array(oddLotHolding, { minLength: TICKERS.length, maxLength: TICKERS.length }),
    targetedCount: fc.integer({ min: 1, max: TICKERS.length }),
    cashCents: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 100_000 })),
    lotSize: fc.constantFrom('1', '10', '0.5'),
  }),
);

const withMinimumTrade = fc
  .tuple(market, fc.integer({ min: 1, max: 1_000_000 }))
  .map(([m, cents]) => ({ ...m, options: { ...m.options, minimumTradeValue: usd(new Decimal(cents).dividedBy(100)) } }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const lotOf = (options: RebalanceOptions) => new Decimal(options.lotSize!);
const surplusOf = (plan: RebalancePlan, ticker: string) => {
  const line = plan.allocations.find((candidate) => candidate.ticker === ticker)!;
  return line.price.amount.times(line.projectedQuantity).minus(line.targetWeight.fraction.times(plan.totalValue.amount));
};

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe('rebalancing properties (random portfolios)', () => {
  it('never spends cash it does not have, and the cash adds up', async () => {
    await fc.assert(
      fc.property(fc.oneof(market, withMinimumTrade), ({ portfolio, options }) => {
        const plan = portfolio.rebalance(options);
        const sells = plan.sells.reduce((total, trade) => total.plus(trade.notional), usd(0));
        const buys = plan.buys.reduce((total, trade) => total.plus(trade.notional), usd(0));

        expect(plan.cashAfter.isNegative()).toBe(false);
        expect(plan.cashAfter.equals(plan.cashBefore.plus(sells).minus(buys))).toBe(true);
        expect(portfolio.apply(plan).cash.equals(plan.cashAfter)).toBe(true);
      }),
      RUNS,
    );
  });

  it('only sells what is held, trades each stock once, and lists sells before buys', async () => {
    await fc.assert(
      fc.property(fc.oneof(market, withMinimumTrade), ({ portfolio, options }) => {
        const plan = portfolio.rebalance(options);
        const tickers = plan.trades.map((trade) => trade.ticker);

        expect(new Set(tickers).size).toBe(tickers.length);
        expect(plan.trades.every((trade) => trade.quantity.greaterThan(0))).toBe(true);
        for (const sell of plan.sells) {
          expect(sell.quantity.lessThanOrEqualTo(portfolio.quantityOf(sell.ticker))).toBe(true);
        }
        const firstBuy = plan.trades.findIndex((trade) => trade.side === 'BUY');
        if (firstBuy >= 0) expect(plan.trades.slice(firstBuy).every((trade) => trade.side === 'BUY')).toBe(true);
      }),
      RUNS,
    );
  });

  it('trades whole lots only, except when selling an entire position', async () => {
    await fc.assert(
      fc.property(fc.oneof(market, withMinimumTrade, oddLotMarket), ({ portfolio, options }) => {
        const lot = lotOf(options);
        for (const trade of portfolio.rebalance(options).trades) {
          const isFullExit = trade.side === 'SELL' && trade.quantity.equals(portfolio.quantityOf(trade.ticker));
          if (!isFullExit) expect(trade.quantity.dividedBy(lot).isInteger()).toBe(true);
        }
      }),
      RUNS,
    );
  });

  it('buys only wanted stocks and fully exits unwanted ones', async () => {
    await fc.assert(
      fc.property(market, ({ portfolio, options }) => {
        const plan = portfolio.rebalance(options);
        for (const buy of plan.buys) {
          expect(portfolio.allocation.weightOf(buy.ticker).isZero()).toBe(false);
        }
        if (plan.status === 'REBALANCE') {
          for (const line of plan.allocations) {
            if (line.targetWeight.isZero()) expect(line.projectedQuantity.isZero()).toBe(true);
          }
        }
      }),
      RUNS,
    );
  });

  it('leaves no stock a lot or more over target and no affordable gap unfilled', async () => {
    await fc.assert(
      fc.property(market, ({ portfolio, options }) => {
        const plan = portfolio.rebalance(options);
        if (plan.status !== 'REBALANCE') return;
        const lot = lotOf(options);

        for (const line of plan.allocations) {
          if (line.targetWeight.isZero()) continue;
          const lotValue = line.price.amount.times(lot);
          const surplus = surplusOf(plan, line.ticker);
          // Overweight only: a buy that "buy less" trimmed can stay several lots short, but only
          // when cash cannot pay for another lot, which the next check pins down.
          expect(surplus.lessThan(lotValue)).toBe(true);
          if (surplus.isNegative() && !surplus.isZero()) {
            expect(lotValue.greaterThan(plan.cashAfter.amount)).toBe(true);
          }
        }
      }),
      RUNS,
    );
  });

  it('never moves the portfolio further from target, idle cash included', async () => {
    // Total gap in weight points: |cash weight| + Σ |weight − target|. The epsilon absorbs
    // the rounding of weights (divisions) at 50 significant digits.
    const epsilon = new Decimal('1e-30');
    await fc.assert(
      fc.property(fc.oneof(market, withMinimumTrade), ({ portfolio, options }) => {
        const plan = portfolio.rebalance(options);
        const before = plan.valuation.cashWeight.abs().plus(
          plan.valuation.assets.reduce((total, asset) => total.plus(asset.drift.abs()), new Decimal(0)),
        );
        const after = plan.projectedCashWeight.abs().plus(
          plan.allocations.reduce(
            (total, line) => total.plus(line.projectedWeight.minus(line.targetWeight.fraction).abs()),
            new Decimal(0),
          ),
        );
        expect(after.lessThanOrEqualTo(before.plus(epsilon))).toBe(true);
      }),
      RUNS,
    );
  });

  // withMinimumTrade is left out on purpose: dropping dust trades can strand cash
  // or leave a gap that a later run acts on (accepted; documented in the README).
  it('is stable: executing a plan and rebalancing again asks for nothing more', async () => {
    await fc.assert(
      fc.property(fc.oneof(market, oddLotMarket), ({ portfolio, options }) => {
        const after = portfolio.apply(portfolio.rebalance(options));
        const again = after.rebalance(options);
        expect(again.trades).toEqual([]);
      }),
      RUNS,
    );
  });

  it('respects the minimum trade value', async () => {
    await fc.assert(
      fc.property(withMinimumTrade, ({ portfolio, options }) => {
        for (const trade of portfolio.rebalance(options).trades) {
          expect(trade.notional.compareTo(options.minimumTradeValue!)).toBeGreaterThanOrEqual(0);
        }
      }),
      RUNS,
    );
  });

  it('reports BALANCED with a minimum trade value only when no trade would help at all', async () => {
    await fc.assert(
      fc.property(withMinimumTrade, ({ portfolio, options }) => {
        const { minimumTradeValue: _ignored, ...noMinimum } = options;
        const plan = portfolio.rebalance(options);
        const withoutMinimum = portfolio.rebalance(noMinimum);
        if (plan.status === 'BALANCED') expect(withoutMinimum.trades).toEqual([]);
        if (plan.status === 'BELOW_MINIMUM_TRADE') expect(withoutMinimum.requiresTrading).toBe(true);
      }),
      RUNS,
    );
  });

  it('does nothing while every drift is inside the tolerance', async () => {
    await fc.assert(
      fc.property(market, fc.integer({ min: 0, max: 100 }), ({ portfolio, options }, tolerancePercent) => {
        const driftTolerance = Weight.percent(tolerancePercent);
        const plan = portfolio.rebalance({ ...options, driftTolerance });
        if (portfolio.valuate().maxAbsoluteDrift().lessThanOrEqualTo(driftTolerance.fraction)) {
          expect(plan.trades).toEqual([]);
        }
      }),
      RUNS,
    );
  });

  it('is deterministic: the order positions are given in does not change the plan', async () => {
    await fc.assert(
      fc.property(market, ({ portfolio, options }) => {
        const reversed = Portfolio.create({
          currency: portfolio.currency,
          cash: portfolio.cash,
          positions: [...portfolio.positions].reverse(),
          allocation: portfolio.allocation,
        });
        expect(reversed.rebalance(options).toString()).toBe(portfolio.rebalance(options).toString());
      }),
      RUNS,
    );
  });
});
