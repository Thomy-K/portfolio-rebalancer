/**
 * Walk-through of the exercise's own example: aim for 40% META / 60% AAPL.
 *
 *     pnpm demo
 */
import {
  InMemoryPriceSource,
  LotSize,
  Money,
  Portfolio,
  Position,
  type RebalancePlan,
  TargetAllocation,
  Weight,
} from '../src/index.js';

const usd = (amount: number | string) => Money.of(amount, 'USD');

// 1. Market data: in production this adapter would wrap a broker or quotes API.
const market = new InMemoryPriceSource()
  .setPrice('META', usd('512.40'))
  .setPrice('AAPL', usd('189.95'))
  .setPrice('TSLA', usd('248.10'));

const meta = market.stock('META');
const aapl = market.stock('AAPL');
const tsla = market.stock('TSLA');

// 2. Today the portfolio is heavy on META and holds TSLA, which is no longer wanted.
const portfolio = Portfolio.create({
  currency: 'USD',
  cash: usd(1_000),
  positions: [Position.of(meta, 30), Position.of(aapl, 20), Position.of(tsla, 8)],
  allocation: TargetAllocation.of([
    [meta, Weight.percent(40)],
    [aapl, Weight.percent(60)],
  ]),
});

show('Whole shares', portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES }));
show('Fractional shares', portfolio.rebalance({ lotSize: LotSize.FRACTIONAL }));
show(
  'Whole shares, 5% tolerance band, no trades under USD 500',
  portfolio.rebalance({
    lotSize: LotSize.WHOLE_SHARES,
    driftTolerance: Weight.percent(5),
    minimumTradeValue: usd(500),
  }),
);

// 3. Executing the plan and asking again yields nothing to do: the plan is stable.
const plan = portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES });
const rebalanced = portfolio.apply(plan);
show('Same portfolio after executing the whole-share plan', rebalanced.rebalance({ lotSize: LotSize.WHOLE_SHARES }));

function show(title: string, plan: RebalancePlan): void {
  const pct = (fraction: { times(n: number): { toFixed(d: number): string } }) => `${fraction.times(100).toFixed(2)}%`;

  console.log(`\n━━ ${title} ━━  [${plan.status}]  total ${plan.totalValue.format()}`);
  console.table(
    plan.allocations.map((line) => ({
      ticker: line.ticker,
      price: line.price.format(),
      'qty now': line.currentQuantity.toString(),
      'qty after': line.projectedQuantity.toString(),
      'weight now': pct(line.currentWeight),
      'weight after': pct(line.projectedWeight),
      target: line.targetWeight.toString(),
    })),
  );
  console.log(plan.toString());
  console.log(
    `cash ${plan.cashBefore.format()} → ${plan.cashAfter.format()} · turnover ${plan.turnover.format()} · ` +
      `max drift ${pct(plan.valuation.maxAbsoluteDrift())} → ${pct(plan.projectedMaxDrift)}`,
  );
}
