import { describe, expect, it } from 'vitest';
import {
  Currency,
  CurrencyMismatchError,
  Decimal,
  InMemoryPriceSource,
  InvalidAllocationError,
  InvalidPlanError,
  InvalidPositionError,
  InvalidPriceError,
  LotSize,
  MarketStock,
  Money,
  Portfolio,
  PortfolioValuation,
  Position,
  PriceUnavailableError,
  RebalancePlan,
  type Stock,
  TargetAllocation,
  Ticker,
  Trade,
  Weight,
} from '../../src/index.js';
import { scenario, usd } from '../support/builders.js';

describe('Stock and price sources', () => {
  it('reads the latest price every time it is asked', () => {
    const market = new InMemoryPriceSource().setPrice('META', usd(500));
    const meta = market.stock('meta');
    expect(meta.ticker).toBe('META');
    expect(meta.currentPrice().equals(usd(500))).toBe(true);
    market.setPrice('META', usd(510));
    expect(meta.currentPrice().equals(usd(510))).toBe(true);
    expect(meta.toString()).toBe('META');
  });

  it('fails clearly when no price is available', () => {
    const stock = new MarketStock(Ticker('NOPE'), new InMemoryPriceSource());
    expect(() => stock.currentPrice()).toThrow(PriceUnavailableError);
  });
});

describe('Position', () => {
  const stock = new InMemoryPriceSource().setPrice('META', usd(1)).stock('META');

  it('accepts whole and fractional quantities', () => {
    expect(Position.of(stock, 10).toString()).toBe('10 META');
    expect(Position.of(stock, '0.125').withQuantity(2).quantity.toString()).toBe('2');
  });

  it('treats a negative zero as an empty position, but still refuses real negatives', () => {
    expect(Position.of(stock, -0).quantity.toString()).toBe('0');
    expect(Position.of(stock, new Decimal(0).negated()).quantity.toString()).toBe('0');
    expect(() => Position.of(stock, '-0.000001')).toThrow(InvalidPositionError);
  });

  it.each([-1, Number.NaN, 'many'])('refuses the quantity %j (long-only, finite)', (quantity) => {
    expect(() => Position.of(stock, quantity)).toThrow(InvalidPositionError);
  });
});

describe('TargetAllocation', () => {
  const market = new InMemoryPriceSource();
  const meta = market.stock('META');
  const aapl = market.stock('AAPL');
  const msft = market.stock('MSFT');

  it('accepts weights that add up to exactly 100%', () => {
    const allocation = TargetAllocation.of([
      [meta, Weight.percent('33.33')],
      [aapl, Weight.percent('33.33')],
      [msft, Weight.percent('33.34')],
    ]);
    expect(allocation.size).toBe(3);
    expect(allocation.toString()).toBe('33.33% AAPL, 33.33% META, 33.34% MSFT');
    expect(allocation.weightOf(Ticker('META')).equals(Weight.percent('33.33'))).toBe(true);
    expect(allocation.weightOf(Ticker('TSLA')).isZero()).toBe(true);
    expect(allocation.includes(Ticker('TSLA'))).toBe(false);
  });

  it('accepts float inputs that are exact in decimal (0.1 + 0.2 + 0.7)', () => {
    expect(() =>
      TargetAllocation.of([
        [meta, Weight.fraction(0.1)],
        [aapl, Weight.fraction(0.2)],
        [msft, Weight.fraction(0.7)],
      ]),
    ).not.toThrow();
  });

  it.each([
    ['under 100%', [[40], [50]]],
    ['over 100%', [[60], [50]]],
  ])('rejects weights %s', (_, weights) => {
    const stocks = [meta, aapl];
    expect(() =>
      TargetAllocation.of(weights.map(([percent], index) => [stocks[index]!, Weight.percent(percent!)] as const)),
    ).toThrow(InvalidAllocationError);
  });

  it('rejects duplicates and empty allocations', () => {
    expect(() =>
      TargetAllocation.of([
        [meta, Weight.percent(50)],
        [market.stock('meta'), Weight.percent(50)],
      ]),
    ).toThrow(/more than once/);
    expect(() => TargetAllocation.of([])).toThrow(InvalidAllocationError);
    expect(() => TargetAllocation.equalWeight([])).toThrow(InvalidAllocationError);
  });

  it.each([1, 3, 6, 7, 9, 11, 13])('splits evenly between %i stocks and still adds up to exactly 100%%', (count) => {
    const stocks = Array.from({ length: count }, (_, index) => market.stock(`S${index}`));
    const allocation = TargetAllocation.equalWeight(stocks);
    expect(allocation.size).toBe(count);
  });
});

describe('Portfolio', () => {
  it('keeps one position per ticker, drops empty ones and sorts them', () => {
    const { portfolio } = scenario({
      prices: { META: 500, AAPL: 200, MSFT: 300 },
      holdings: { META: 2, AAPL: 3, MSFT: 0 },
      targets: { META: 100 },
    });
    expect(portfolio.positions.map((position) => position.toString())).toEqual(['3 AAPL', '2 META']);
    expect(portfolio.quantityOf(Ticker('META')).toString()).toBe('2');
    expect(portfolio.quantityOf(Ticker('TSLA')).toString()).toBe('0');
  });

  it('rejects duplicated positions, foreign or negative cash', () => {
    const market = new InMemoryPriceSource();
    const meta = market.stock('META');
    const allocation = TargetAllocation.of([[meta, Weight.FULL]]);
    expect(() =>
      Portfolio.create({ currency: 'USD', allocation, positions: [Position.of(meta, 1), Position.of(meta, 2)] }),
    ).toThrow(InvalidPositionError);
    expect(() => Portfolio.create({ currency: 'USD', allocation, cash: Money.of(1, 'EUR') })).toThrow(
      CurrencyMismatchError,
    );
    expect(() => Portfolio.create({ currency: 'USD', allocation, cash: usd(-1) })).toThrow(InvalidPositionError);
    expect(Portfolio.create({ currency: 'usd', allocation }).cash.equals(usd(0))).toBe(true);
  });

  it('values every held or targeted stock, and reports weights and drift', () => {
    const { portfolio } = scenario({
      cash: 200,
      prices: { META: 500, AAPL: 200, TSLA: 100 },
      holdings: { META: 1, TSLA: 3 },
      targets: { META: 40, AAPL: 60 },
    });
    const valuation = portfolio.valuate();

    expect(valuation.totalValue.equals(usd(1000))).toBe(true);
    expect(valuation.investedValue.equals(usd(800))).toBe(true);
    expect(valuation.cashWeight.toString()).toBe('0.2');
    expect(valuation.assets.map((asset) => asset.ticker)).toEqual(['AAPL', 'META', 'TSLA']);

    const meta = valuation.asset(Ticker('META'))!;
    expect(meta.currentWeight.toString()).toBe('0.5');
    expect(meta.drift.toString()).toBe('0.1');
    expect(valuation.asset(Ticker('AAPL'))!.drift.toString()).toBe('-0.6');
    expect(valuation.asset(Ticker('NOPE'))).toBeUndefined();
    expect(valuation.maxAbsoluteDrift().toString()).toBe('0.6');
  });

  it('reads each price exactly once per valuation, so one plan never mixes two market states', () => {
    let calls = 0;
    const ticking: Stock = {
      ticker: Ticker('TICK'),
      currentPrice: () => usd(100 + calls++),
    };
    const portfolio = Portfolio.create({
      currency: 'USD',
      cash: usd(1000),
      positions: [Position.of(ticking, 1)],
      allocation: TargetAllocation.of([[ticking, Weight.FULL]]),
    });

    const plan = portfolio.rebalance({ lotSize: 1 });
    expect(calls).toBe(1);
    expect(plan.trades.every((trade) => trade.price.equals(usd(100)))).toBe(true);
  });

  it.each([
    ['zero', () => usd(0), InvalidPriceError],
    ['negative', () => usd(-5), InvalidPriceError],
    ['in another currency', () => Money.of(5, 'EUR'), CurrencyMismatchError],
    ['not Money at all', () => 5 as unknown as Money, InvalidPriceError],
    [
      'a crash in the price feed',
      () => {
        throw new Error('socket closed');
      },
      PriceUnavailableError,
    ],
  ])('refuses a price that is %s', (_, currentPrice, expected) => {
    const broken: Stock = { ticker: Ticker('BRKN'), currentPrice };
    const portfolio = Portfolio.create({
      currency: 'USD',
      positions: [Position.of(broken, 1)],
      allocation: TargetAllocation.of([[broken, Weight.FULL]]),
    });
    expect(() => portfolio.valuate()).toThrow(expected);
  });

  it('keeps the cause when the price feed crashes', () => {
    const cause = new Error('socket closed');
    const broken: Stock = {
      ticker: Ticker('BRKN'),
      currentPrice: () => {
        throw cause;
      },
    };
    const portfolio = Portfolio.create({ currency: 'USD', allocation: TargetAllocation.of([[broken, Weight.FULL]]) });
    expect(() => portfolio.valuate()).toThrow(expect.objectContaining({ cause }));
  });

  it('is immutable: changes return new portfolios', () => {
    const { market, portfolio } = scenario({ prices: { META: 10, AAPL: 10 }, holdings: { META: 1 }, targets: { META: 100 } });
    const moved = portfolio.withAllocation(TargetAllocation.of([[market.stock('AAPL'), Weight.FULL]]));
    const funded = portfolio.withCash(usd(50));

    expect(portfolio.allocation.includes(Ticker('AAPL'))).toBe(false);
    expect(moved.allocation.includes(Ticker('AAPL'))).toBe(true);
    expect(portfolio.cash.isZero()).toBe(true);
    expect(funded.cash.equals(usd(50))).toBe(true);
  });

  it('PortfolioValuation.capture validates its input like Portfolio.create', () => {
    const { market, portfolio } = scenario({ prices: { META: 100 }, holdings: { META: 5 }, targets: { META: 100 } });
    const meta = market.stock('META');
    const capture = (cash: Money, positions: Position[]) =>
      PortfolioValuation.capture({ currency: Currency('USD'), cash, positions, allocation: portfolio.allocation });

    expect(() => capture(usd(-1), [])).toThrow(InvalidPositionError);
    expect(() => capture(Money.of(1, 'EUR'), [])).toThrow(CurrencyMismatchError);
    expect(() => capture(usd(0), [Position.of(meta, 5), Position.of(meta, 50)])).toThrow(InvalidPositionError);
    expect(capture(usd(0), [Position.of(meta, 5)]).asset(meta.ticker)?.quantity.toString()).toBe('5');
  });

  describe('apply', () => {
    it('executes a plan at its prices', () => {
      const { portfolio } = scenario({
        cash: 0,
        prices: { META: 500, AAPL: 200 },
        holdings: { META: 10 },
        targets: { META: 40, AAPL: 60 },
      });
      const after = portfolio.apply(portfolio.rebalance({ lotSize: 1 }));
      expect(after.positions.map(String)).toEqual(['15 AAPL', '4 META']);
      expect(after.cash.equals(usd(0))).toBe(true);
    });

    it('refuses a plan made for another portfolio', () => {
      const rich = scenario({ cash: 10_000, prices: { META: 100 }, targets: { META: 100 } }).portfolio;
      const poor = rich.withCash(usd(0));
      expect(() => poor.apply(rich.rebalance())).toThrow(InvalidPlanError);
      // Each condition of the stale-plan check on its own, not caught later by the cash check:
      // a withdrawal, a deposit, and a position that appeared after planning.
      expect(() => poor.apply(rich.rebalance())).toThrow(/different portfolio state/);
      expect(() => rich.withCash(usd(20_000)).apply(rich.rebalance())).toThrow(/different portfolio state/);
      const { portfolio: planned, market } = scenario({ cash: 1000, prices: { META: 100, AAPL: 10 }, holdings: { META: 5 }, targets: { META: 100 } });
      const grown = Portfolio.create({
        currency: 'USD',
        cash: planned.cash,
        positions: [...planned.positions, Position.of(market.stock('AAPL'), 3)],
        allocation: planned.allocation,
      });
      expect(() => grown.apply(planned.rebalance())).toThrow(/different portfolio state/);

      const holder = scenario({ prices: { META: 100 }, holdings: { META: 5 }, targets: { META: 100 } }).portfolio;
      const seller = holder.withAllocation(
        TargetAllocation.of([[new InMemoryPriceSource().setPrice('AAPL', usd(1)).stock('AAPL'), Weight.FULL]]),
      );
      const sellPlan = seller.rebalance();
      expect(() => holder.withCash(usd(0)).apply(sellPlan)).not.toThrow();
      expect(() => Portfolio.create({ currency: 'USD', allocation: holder.allocation }).apply(sellPlan)).toThrow(
        /different portfolio state/,
      );
    });

    it('keeps reading prices from its own stocks, whatever Stock object a trade carries', () => {
      // A custom strategy could pass a same-ticker Stock bound to another price source.
      const foreignPrice = (ticker: string, price: number) => new InMemoryPriceSource().setPrice(ticker, usd(price)).stock(ticker);

      const buyer = scenario({ cash: 100, prices: { TSLA: 10 }, targets: { TSLA: 100 } }).portfolio;
      const foreignTsla = foreignPrice('TSLA', 1_000_000);
      const bought = buyer.apply(RebalancePlan.of('REBALANCE', buyer.valuate(), [Trade.buy(foreignTsla, new Decimal(5), usd(10))]));
      expect(bought.valuate().totalValue.equals(usd(100))).toBe(true);
      expect(bought.positions[0]!.stock).not.toBe(foreignTsla);

      const seller = scenario({ prices: { META: 100 }, holdings: { META: 5 }, targets: { META: 100 } }).portfolio;
      const foreignMeta = foreignPrice('META', 1);
      const sold = seller.apply(RebalancePlan.of('REBALANCE', seller.valuate(), [Trade.sell(foreignMeta, new Decimal(1), usd(100))]));
      expect(sold.valuate().totalValue.equals(usd(500))).toBe(true);
      expect(sold.positions[0]!.stock).not.toBe(foreignMeta);
    });

    it('keeps its own targeted Stock when a hand-built valuation carries a foreign one', () => {
      const buyer = scenario({ cash: 100, prices: { TSLA: 10 }, targets: { TSLA: 100 } }).portfolio;
      const foreignTsla = new InMemoryPriceSource().setPrice('TSLA', usd(10)).stock('TSLA');
      const valuation = PortfolioValuation.capture({
        currency: Currency('USD'),
        cash: usd(100),
        positions: [],
        allocation: TargetAllocation.of([[foreignTsla, Weight.FULL]]),
      });
      const bought = buyer.apply(RebalancePlan.of('REBALANCE', valuation, [Trade.buy(foreignTsla, new Decimal(5), usd(10))]));
      expect(bought.positions[0]!.stock).not.toBe(foreignTsla);
      expect(bought.positions[0]!.stock).toBe(buyer.allocation.stockOf(Ticker('TSLA')));
    });

    it('refuses a plan that was already applied (double submit)', () => {
      const { portfolio } = scenario({
        prices: { META: '512.40', AAPL: '189.95' },
        holdings: { META: 30, AAPL: 20 },
        targets: { META: 40, AAPL: 60 },
      });
      const options = { lotSize: LotSize.WHOLE_SHARES };
      const plan = portfolio.rebalance(options);
      const once = portfolio.apply(plan);
      expect(() => once.apply(plan)).toThrow(InvalidPlanError);
      expect(once.rebalance(options).requiresTrading).toBe(false);
    });

    it('refuses a plan in another currency', () => {
      const market = new InMemoryPriceSource().setPrice('SAP', Money.of(100, 'EUR'));
      const sap = market.stock('SAP');
      const eur = Portfolio.create({ currency: 'EUR', cash: Money.of(100, 'EUR'), allocation: TargetAllocation.of([[sap, Weight.FULL]]) });
      const usdPortfolio = scenario({ prices: { META: 1 }, targets: { META: 100 } }).portfolio;
      expect(() => usdPortfolio.apply(eur.rebalance())).toThrow(CurrencyMismatchError);
    });
  });
});
