# Portfolio Rebalancer

A `Portfolio` holds stocks and cash, aims for a target allocation (e.g. 40% META / 60% AAPL)
and answers: **what should I sell and what should I buy to get back on target?**

```ts
const market = new InMemoryPriceSource()
  .setPrice('META', Money.of('512.40', 'USD'))
  .setPrice('AAPL', Money.of('189.95', 'USD'));
const meta = market.stock('META');
const aapl = market.stock('AAPL');

const portfolio = Portfolio.create({
  currency: 'USD',
  positions: [Position.of(meta, 30), Position.of(aapl, 20)],
  allocation: TargetAllocation.of([
    [meta, Weight.percent(40)],
    [aapl, Weight.percent(60)],
  ]),
});

const plan = portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES });
plan.sells;     // [SELL 15 META @ USD 512.40 = USD 7,686.00]
plan.buys;      // [BUY 40 AAPL @ USD 189.95 = USD 7,598.00]
plan.cashAfter; // USD 88.00: not enough for another share of either
```

```bash
pnpm install
pnpm check   # typecheck + tests
pnpm demo    # walk-through in the terminal
```

## Web app

```bash
pnpm dev                         # http://localhost:5173
pnpm build:web && pnpm preview   # production build
```

Edit holdings, cash, prices and targets; the orders update as you type. The portfolio is saved in
the browser and can be exported to a file. Live prices come from Yahoo Finance's unofficial chart
endpoint through the dev/preview server's proxy: served as plain static files, `dist-web/` keeps
prices as typed.

## Design

- `src/domain`: what a portfolio is. `Stock` (interface with `currentPrice()`), `Position`,
  `TargetAllocation`, `Portfolio`, and value objects (`Money`, `Weight`, `Ticker`) that are
  validated on creation and immutable.
- `src/rebalancing`: what to do about it. A `RebalanceStrategy` interface, the default
  `TargetWeightRebalancer`, and the resulting `RebalancePlan` of `Trade`s.

Key decisions:

- **Exact decimals, never `number`.** A float rounding error can make a plan spend cash it doesn't have.
- **Each price is read once per plan.** `currentPrice()` is the *last* price and can move mid-calculation.
- **Strategy pattern.** Other rebalancing rules (tax-aware, cash-flow only) are new classes, not edits to `Portfolio`.

## Algorithm

Brokers trade in lots (whole shares, or 0.000001), so rounding each stock on its own can make buys
cost more than sells raise. The rebalancer:

1. trades whole lots toward each target without overshooting; stocks not in the allocation are sold in full;
2. if the plan overspends, sells a bit more or buys a bit less (both are tried);
3. invests leftover cash in the most underweight stock;
4. drops trades below the minimum trade value.

It keeps whichever result ends closest to target, and "do nothing" competes too.
Cost is O(n²) in the number of stocks, whatever the prices or lot size.

**Guarantees** (property-based tests over random portfolios): never spends cash it doesn't have,
never sells more than held, trades whole lots only, never ends further from target, and re-running
after executing a plan asks for nothing more (when no minimum trade value is set).

**Options:** `lotSize` (default 0.000001), `driftTolerance` (do nothing inside the band),
`minimumTradeValue` (skip trades not worth the fees).

**Statuses:** `REBALANCE`, `BALANCED`, `WITHIN_TOLERANCE`, `BELOW_MINIMUM_TRADE`, `EMPTY_PORTFOLIO`.

## Assumptions

- Target weights are shares of the whole value, cash included: idle cash counts as drift.
- One currency per portfolio, long-only, no margin.
- The module plans; it never places orders. Fees, slippage and taxes are out of scope.

## Known limitations

Arithmetic is exact up to 50 significant digits. Beyond that numbers get rounded, so:

- a portfolio needing a lot count of more than 50 digits can be off by a few lots, and cash may no
  longer add up to the cent;
- allocation weights that need more than 50 digits to add up to exactly 100% can be accepted or
  rejected wrongly.

Not fixed on purpose: 50 digits is about 10⁴⁸ dollars with cents, far beyond any real portfolio,
and lifting the limit means unbounded precision on every operation, slowing everything down for a
case that never happens.

## Testing

Unit tests for every object, step and error path, plus property-based tests (`fast-check`).
Push them harder with `PROPERTY_RUNS=20000 pnpm test`.
