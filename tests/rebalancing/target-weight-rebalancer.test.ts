import { describe, expect, it } from 'vitest';
import {
  Decimal,
  InMemoryPriceSource,
  InvalidAmountError,
  InvalidPlanError,
  InvalidRebalanceOptionsError,
  LotSize,
  Money,
  type RebalanceStrategy,
  RebalancePlan,
  Trade,
  Weight,
} from '../../src/index.js';
import { describeTrades, projectedQuantities, scenario, usd } from '../support/builders.js';

describe('Rebalancing to the target allocation', () => {
  describe('the exercise example: 40% META / 60% AAPL', () => {
    const { portfolio } = scenario({
      prices: { META: 500, AAPL: 200 },
      holdings: { META: 10, AAPL: 10 },
      targets: { META: 40, AAPL: 60 },
    });

    it('sells the overweight stock and buys the underweight one', () => {
      // Total 7000: META should be 2800 (5.6 shares), AAPL 4200 (21 shares).
      const plan = portfolio.rebalance({ lotSize: LotSize.FRACTIONAL });
      expect(plan.status).toBe('REBALANCE');
      expect(describeTrades(plan)).toEqual(['SELL 4.4 META', 'BUY 11 AAPL']);
      expect(plan.sells.map((trade) => trade.ticker)).toEqual(['META']);
      expect(plan.buys.map((trade) => trade.ticker)).toEqual(['AAPL']);
      expect(plan.projectedMaxDrift.isZero()).toBe(true);
      expect(plan.cashAfter.isZero()).toBe(true);
    });

    it('with whole shares, buys one AAPL less rather than sell an extra META', () => {
      // Ideal: 5.6 META, 21 AAPL. Moving toward it without crossing: keep 6 META (+2000), buy 11 AAPL (−2200).
      // That overspends by 200. Selling one more META (+500) would leave 300 idle: gaps 300 + 0 + 300 cash = 600.
      // Buying one AAPL less leaves META 200 over and AAPL 200 under: 400. Buying less is closer to target.
      const plan = portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES });
      expect(describeTrades(plan)).toEqual(['SELL 4 META', 'BUY 10 AAPL']);
      expect(plan.cashAfter.isZero()).toBe(true);
    });
  });

  it('sells everything of a stock the allocation no longer wants, odd fractions included', () => {
    const { portfolio } = scenario({
      prices: { META: 100, TSLA: 30 },
      holdings: { META: 1, TSLA: '10.37' },
      targets: { META: 100 },
    });
    const plan = portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES });
    expect(describeTrades(plan)).toEqual(['SELL 10.37 TSLA', 'BUY 3 META']);
    expect(projectedQuantities(plan)).toEqual({ META: '4', TSLA: '0' });
    expect(plan.cashAfter.equals(usd('11.1'))).toBe(true);
  });

  it('buys a targeted stock the portfolio does not hold yet', () => {
    const { portfolio } = scenario({ cash: 1000, prices: { VTI: 250 }, targets: { VTI: 100 } });
    expect(describeTrades(portfolio.rebalance({ lotSize: 1 }))).toEqual(['BUY 4 VTI']);
  });

  it('invests a deposit across the allocation', () => {
    const { portfolio } = scenario({
      cash: 1000,
      prices: { META: 100, AAPL: 100 },
      holdings: { META: 4, AAPL: 6 },
      targets: { META: 40, AAPL: 60 },
    });
    expect(describeTrades(portfolio.rebalance({ lotSize: 1 }))).toEqual(['BUY 6 AAPL', 'BUY 4 META']);
  });

  it('never trades a stock both ways and lists sells before buys', () => {
    const { portfolio } = scenario({
      prices: { A: 10, B: 10, C: 10, D: 10 },
      holdings: { A: 40, D: 60 },
      targets: { A: 25, B: 25, C: 25, D: 25 },
    });
    const plan = portfolio.rebalance({ lotSize: 1 });
    expect(describeTrades(plan)).toEqual(['SELL 15 A', 'SELL 35 D', 'BUY 25 B', 'BUY 25 C']);
  });

  describe('when lots make the target unreachable', () => {
    it('sells one more lot of the most overweight stock when the rounded buys overspend (step 2)', () => {
      // Total 300. Ideal X 1.5 → keep 2 (+100). Ideal Y 1.49 → buy 1 (−101). Cash −1.
      // X is the overweight one (200 vs 150): sell one more. 99 left buys neither X (100) nor Y (101).
      const { portfolio } = scenario({ prices: { X: 100, Y: 101 }, holdings: { X: 3 }, targets: { X: 50, Y: 50 } });
      const plan = portfolio.rebalance({ lotSize: 1 });
      expect(describeTrades(plan)).toEqual(['SELL 2 X', 'BUY 1 Y']);
      expect(plan.cashAfter.equals(usd(99))).toBe(true);
    });

    it('does not sell a pricey lot to fund a small buy when that leaves the portfolio further off target', () => {
      // Total 10,000. Ideal 9.9 A and 100 B. Selling a 1,000 A share to buy 100 B would leave
      // 900 idle and A 900 under: further off than today (A 100 over, B 100 under).
      const { portfolio } = scenario({ prices: { A: 1000, B: 1 }, holdings: { A: 10 }, targets: { A: 99, B: 1 } });
      const plan = portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES });
      expect(plan.trades).toEqual([]);
      expect(plan.projectedMaxDrift.lessThanOrEqualTo(plan.valuation.maxAbsoluteDrift())).toBe(true);
    });

    it('never sells an odd-lot position whole to fund a small buy', () => {
      // A holds 50 shares with board lots of 100: selling one "lot" would exit A entirely and
      // park almost everything in cash. Buying less B is the better answer.
      const { portfolio } = scenario({ prices: { A: 100, B: 1 }, holdings: { A: 50 }, targets: { A: 95, B: 5 } });
      const plan = portfolio.rebalance({ lotSize: 100 });
      expect(plan.sells.map((trade) => trade.ticker)).not.toContain('A');
      expect(plan.projectedMaxDrift.lessThanOrEqualTo(new Decimal('0.05'))).toBe(true);
    });

    it('raises missing cash from the MOST overweight stock when several are overweight (step 2)', () => {
      // Total 500. X ideal 1.5 → keep 2 (+50). Z ideal 1.9 → keep 2 (+10). Y ideal 1.58 → buy 1 (−101). Cash −1.
      // X is further over target than Z, so X sells the extra lot. 99 left buys nothing.
      const { portfolio } = scenario({ prices: { X: 100, Y: 101, Z: 100 }, holdings: { X: 3, Z: 2 }, targets: { X: 30, Y: 32, Z: 38 } });
      const plan = portfolio.rebalance({ lotSize: 1 });
      expect(describeTrades(plan)).toEqual(['SELL 2 X', 'BUY 1 Y']);
      expect(plan.cashAfter.equals(usd(99))).toBe(true);
    });

    it('"buy less" trims the least underweight buy first (step 2)', () => {
      // The rounded buys overspend. Trimming BRK.B (the more underweight) first would end further
      // off target (BUY 3476 AAPL, BUY 868 BRK.B: max drift 1.50% instead of 1.48%).
      const { portfolio } = scenario({
        prices: { AAPL: 1, 'BRK.B': 4, META: 278 },
        holdings: { AAPL: 1, META: '33.25' },
        targets: { AAPL: '37.61', 'BRK.B': '39.06', META: '23.33' },
      });
      expect(describeTrades(portfolio.rebalance({ lotSize: 1 }))).toEqual(['SELL 25 META', 'BUY 3342 AAPL', 'BUY 902 BRK.B']);
    });

    it('spends leftover cash on the most underweight stock (step 3)', () => {
      // Ideal 3.333 / 3.333 / 3.334 shares: buy 3 of each, 100 left.
      // C is the furthest from target (33.4 vs 33.3), so it gets the fourth share.
      const { portfolio } = scenario({
        cash: 1000,
        prices: { A: 100, B: 100, C: 100 },
        targets: { A: '33.33', B: '33.33', C: '33.34' },
      });
      const plan = portfolio.rebalance({ lotSize: 1 });
      expect(describeTrades(plan)).toEqual(['BUY 3 A', 'BUY 3 B', 'BUY 4 C']);
      expect(plan.cashAfter.isZero()).toBe(true);
    });

    it('caps a step 3 multi-lot buy at what cash affords', () => {
      // Odd lots with lots of 10: step 3 must not buy every lot TSLA's gap needs when cash covers fewer.
      const { portfolio } = scenario({
        cash: '166.12',
        prices: { AAPL: 83, NVDA: 3, TSLA: 5 },
        holdings: { AAPL: '19.25', NVDA: '0.25', TSLA: 22 },
        targets: { AAPL: '29.81', NVDA: '2.27', TSLA: '67.92' },
      });
      expect(describeTrades(portfolio.rebalance({ lotSize: 10 }))).toEqual(['SELL 10 AAPL', 'BUY 10 NVDA', 'BUY 190 TSLA']);
    });

    it('breaks ties alphabetically, so the same input always gives the same plan', () => {
      // Ideal 2.5 shares each: buy 2 of each, 200 left, all four equally short.
      const { portfolio } = scenario({
        cash: 1000,
        prices: { A: 100, B: 100, C: 100, D: 100 },
        targets: { A: 25, B: 25, C: 25, D: 25 },
      });
      expect(describeTrades(portfolio.rebalance({ lotSize: 1 }))).toEqual(['BUY 3 A', 'BUY 3 B', 'BUY 2 C', 'BUY 2 D']);
    });

    it('leaves cash idle when no underweight stock is affordable', () => {
      const { portfolio } = scenario({ cash: 999, prices: { BRK: 1000 }, targets: { BRK: 100 } });
      const plan = portfolio.rebalance({ lotSize: 1 });
      expect(plan.status).toBe('BALANCED');
      expect(plan.requiresTrading).toBe(false);
      expect(plan.toString()).toBe('No trades (BALANCED)');
    });

    it('supports any lot size, e.g. board lots of 100 shares', () => {
      const { portfolio } = scenario({ cash: 10_000, prices: { HK: '12.5' }, targets: { HK: 100 } });
      expect(describeTrades(portfolio.rebalance({ lotSize: 100 }))).toEqual(['BUY 800 HK']);
      expect(describeTrades(portfolio.rebalance({ lotSize: 300 }))).toEqual(['BUY 600 HK']);
    });

    it('keeps trades in whole lots when the portfolio holds odd lots', () => {
      // "Sell more" takes C to 0.5 shares, sells that half share (a full exit) and then B; step 3
      // used to add a whole share on top of zero, netting SELL 4.5 C: neither whole shares nor a
      // full exit. It now climbs back to the 0.5 it held, and "buy less" ends closer to target anyway.
      const { portfolio } = scenario({
        cash: 9,
        prices: { A: 108, B: 789, C: 359 },
        holdings: { A: '20.5', B: '1.5', C: '5.5' },
        targets: { A: 94, B: 5, C: 1 },
      });
      const options = { lotSize: LotSize.WHOLE_SHARES };
      const plan = portfolio.rebalance(options);

      expect(describeTrades(plan)).toEqual(['SELL 1 B', 'SELL 5 C', 'BUY 24 A']);
      for (const trade of plan.trades) {
        const isFullExit = trade.side === 'SELL' && trade.quantity.equals(portfolio.quantityOf(trade.ticker));
        expect(isFullExit || trade.quantity.isInteger()).toBe(true);
      }
      expect(portfolio.apply(plan).rebalance(options).trades).toEqual([]);
    });

    it('never buys a fraction of a share back on top of an odd remainder it sold out', () => {
      const { portfolio } = scenario({
        cash: 30,
        prices: { X: 90, Y: 170, Z: 10 },
        holdings: { X: '0.8', Y: 2, Z: 2 },
        targets: { X: 4, Y: 64, Z: 32 },
      });
      const plan = portfolio.rebalance({ lotSize: 1 });
      expect(describeTrades(plan)).toEqual(['BUY 3 Z']); // once ['SELL 1 Y', 'BUY 0.2 X', 'BUY 13 Z']
      expect(portfolio.apply(plan).rebalance({ lotSize: 1 }).trades).toEqual([]);
    });

    it('board lots: sells a whole lot instead of an odd fraction', () => {
      // Here "sell more" wins: it sells MSFT down to zero, then buys back only its 79.379031 odd remainder.
      const { portfolio } = scenario({
        cash: '518622.03',
        prices: { META: '80961.18', MSFT: '46760.11', NVDA: '92787.52' },
        holdings: { META: 827, MSFT: '179.379031', NVDA: 4494 },
        targets: { META: '38.6', MSFT: '0.06', NVDA: '61.34' },
      });
      expect(describeTrades(portfolio.rebalance({ lotSize: 100 }))).toEqual([
        'SELL 100 MSFT',
        'SELL 1300 NVDA',
        'BUY 1500 META',
      ]);
    });
  });

  describe('statuses', () => {
    it('reports an empty portfolio', () => {
      const { portfolio } = scenario({ prices: { META: 1 }, targets: { META: 100 } });
      const plan = portfolio.rebalance();
      expect(plan.status).toBe('EMPTY_PORTFOLIO');
      expect(plan.trades).toEqual([]);
      expect(plan.projectedCashWeight.isZero()).toBe(true);
    });

    it('reports a portfolio exactly on target', () => {
      const { portfolio } = scenario({
        prices: { META: 100, AAPL: 100 },
        holdings: { META: 4, AAPL: 6 },
        targets: { META: 40, AAPL: 60 },
      });
      expect(portfolio.rebalance().status).toBe('BALANCED');
    });

    it('does nothing inside the drift tolerance and rebalances outside it', () => {
      const { portfolio } = scenario({
        prices: { META: 100, AAPL: 100 },
        holdings: { META: 43, AAPL: 57 }, // 3 points off
        targets: { META: 40, AAPL: 60 },
      });
      expect(portfolio.rebalance({ driftTolerance: Weight.percent(5) }).status).toBe('WITHIN_TOLERANCE');
      expect(portfolio.rebalance({ driftTolerance: Weight.percent(3) }).status).toBe('WITHIN_TOLERANCE');
      expect(describeTrades(portfolio.rebalance({ driftTolerance: Weight.percent(2) }))).toEqual([
        'SELL 3 META',
        'BUY 3 AAPL',
      ]);
    });

    it('counts idle cash as drift even when every stock is closer to target than the cash is', () => {
      // Total 10,000: A and B at 45% each (5 points under), cash at 10%.
      const { portfolio } = scenario({ cash: 1000, prices: { A: 100, B: 100 }, holdings: { A: 45, B: 45 }, targets: { A: 50, B: 50 } });
      expect(describeTrades(portfolio.rebalance({ lotSize: 1, driftTolerance: Weight.percent(7) }))).toEqual(['BUY 5 A', 'BUY 5 B']);
      expect(portfolio.rebalance({ lotSize: 1, driftTolerance: Weight.percent(10) }).status).toBe('WITHIN_TOLERANCE');
    });

    it('counts idle cash as drift, so a deposit triggers investing', () => {
      const { portfolio } = scenario({
        cash: 100,
        prices: { META: 100 },
        holdings: { META: 9 },
        targets: { META: 100 },
      });
      expect(portfolio.rebalance({ driftTolerance: Weight.percent(10) }).status).toBe('WITHIN_TOLERANCE');
      expect(describeTrades(portfolio.rebalance({ driftTolerance: Weight.percent(5) }))).toEqual(['BUY 1 META']);
    });
  });

  describe('minimum trade value', () => {
    it('drops trades too small to be worth their fees', () => {
      const { portfolio } = scenario({
        prices: { META: 10, AAPL: 10 },
        holdings: { META: 41, AAPL: 59 },
        targets: { META: 40, AAPL: 60 },
      });
      expect(describeTrades(portfolio.rebalance({ lotSize: 1 }))).toEqual(['SELL 1 META', 'BUY 1 AAPL']);
      const plan = portfolio.rebalance({ lotSize: 1, minimumTradeValue: usd(50) });
      expect(plan.status).toBe('BELOW_MINIMUM_TRADE');
      expect(plan.trades).toEqual([]);
    });

    it('says when it is off target only because every helpful trade is below the minimum', () => {
      // All cash, nothing invested: 100% off target, yet each 200 buy is under the 500 minimum.
      const cashOnly = scenario({
        cash: 1000,
        prices: { A: 1, B: 1, C: 1, D: 1, E: 1 },
        targets: { A: 20, B: 20, C: 20, D: 20, E: 20 },
      }).portfolio;
      const plan = cashOnly.rebalance({ minimumTradeValue: usd(500) });
      expect(plan.status).toBe('BELOW_MINIMUM_TRADE');
      expect(plan.trades).toEqual([]);

      // 33 points off target; without a minimum, fractional lots would close the gap.
      const short = scenario({ cash: 50, prices: { AAA: 10 }, holdings: { AAA: 10 }, targets: { AAA: 100 } }).portfolio;
      expect(short.rebalance({}).trades).toHaveLength(1);
      expect(short.rebalance({ minimumTradeValue: usd(100) }).status).toBe('BELOW_MINIMUM_TRADE');
    });

    it('still reports BALANCED with a minimum when lots allow no closer plan anyway', () => {
      const { portfolio } = scenario({ cash: 999, prices: { BRK: 1000 }, targets: { BRK: 100 } });
      const plan = portfolio.rebalance({ lotSize: 1, minimumTradeValue: usd(10) });
      expect(plan.status).toBe('BALANCED');
      expect(plan.trades).toEqual([]);
    });

    it('trims buys that relied on a dropped sell, so the plan stays affordable', () => {
      // Total 1000. Sell 1 A (+50) and 2 C (+500) to fund 22 B (−550).
      // With a 60 minimum the A sale is dust, so the B buy is trimmed by the 50 it was counting on.
      const { portfolio } = scenario({
        prices: { A: 50, B: 25, C: 250 },
        holdings: { A: 10, C: 2 },
        targets: { A: 45, B: 55 },
      });
      expect(describeTrades(portfolio.rebalance({ lotSize: 1 }))).toEqual(['SELL 1 A', 'SELL 2 C', 'BUY 22 B']);

      const plan = portfolio.rebalance({ lotSize: 1, minimumTradeValue: usd(60) });
      expect(describeTrades(plan)).toEqual(['SELL 2 C', 'BUY 20 B']);
      expect(plan.cashAfter.isNegative()).toBe(false);
    });

    it('drops a trimmed buy entirely when it falls under the minimum', () => {
      // Sell 2 A (+40) and use it with the 20 of cash to buy 3 B (−60). With a 50 minimum
      // the sell is dust; trimming B to what 20 of cash affords leaves a 20 buy, also dust.
      const { portfolio } = scenario({
        cash: 20,
        prices: { A: 20, B: 20 },
        holdings: { A: 22, B: 2 },
        targets: { A: 80, B: 20 },
      });
      expect(describeTrades(portfolio.rebalance({ lotSize: 1 }))).toEqual(['SELL 2 A', 'BUY 3 B']);
      const plan = portfolio.rebalance({ lotSize: 1, minimumTradeValue: usd(50) });
      expect(plan.trades).toEqual([]);
      expect(plan.cashAfter.equals(usd(20))).toBe(true);
    });

    it('drops a sell that only funded buys which turned out to be dust', () => {
      // Without a minimum: sell 1 A (100) to buy 2 B (80). With a 90 minimum the B buy is dust;
      // a lone SELL 1 A would only park 100 in cash and double the drift, so nothing is traded.
      const { portfolio } = scenario({ prices: { A: 100, B: 40 }, holdings: { A: 10 }, targets: { A: 95, B: 5 } });
      expect(describeTrades(portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES }))).toEqual(['SELL 1 A', 'BUY 2 B']);

      const plan = portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES, minimumTradeValue: usd(90) });
      expect(plan.trades).toEqual([]);
      expect(plan.projectedMaxDrift.lessThanOrEqualTo(plan.valuation.maxAbsoluteDrift())).toBe(true);
    });

    const twoBuys = () =>
      scenario({
        prices: { A: 40, B: 10, C: 10, D: 100 },
        holdings: { A: 5, B: 10, C: 10, D: 6 },
        targets: { A: 16, B: '34.2', C: '19.8', D: 30 },
      }).portfolio;

    it('trims the least underweight buy first', () => {
      // Unfiltered: SELL 1 A (40), SELL 3 D, BUY 24 B (surplus −2), BUY 10 C (surplus +2). Dropping A leaves 40 short: C gives up 4.
      expect(describeTrades(twoBuys().rebalance({ lotSize: 1 }))).toEqual(['SELL 1 A', 'SELL 3 D', 'BUY 24 B', 'BUY 10 C']);
      expect(describeTrades(twoBuys().rebalance({ lotSize: 1, minimumTradeValue: usd(50) }))).toEqual([
        'SELL 3 D',
        'BUY 24 B',
        'BUY 6 C',
      ]);
    });

    it('keeps a trade worth exactly the minimum', () => {
      expect(describeTrades(twoBuys().rebalance({ lotSize: 1, minimumTradeValue: usd(40) }))).toEqual([
        'SELL 1 A',
        'SELL 3 D',
        'BUY 24 B',
        'BUY 10 C',
      ]);
    });

    it('never trims a buy past zero into a sell', () => {
      // Three 40-dollar dust sells leave 120 short; B's 60 buy is cut to nothing (not to SELL 6 B), then C gives up 6.
      // B and C are equally underweight, so the alphabetical tie-break trims B first.
      const { portfolio } = scenario({
        prices: { B: 10, C: 10, D: 100, E: 40, F: 40, G: 40 },
        holdings: { B: 10, C: 10, D: 12, E: 5, F: 5, G: 5 },
        targets: { B: 8, C: 23, D: 45, E: 8, F: 8, G: 8 },
      });
      expect(describeTrades(portfolio.rebalance({ lotSize: 1 }))).toEqual([
        'SELL 3 D',
        'SELL 1 E',
        'SELL 1 F',
        'SELL 1 G',
        'BUY 6 B',
        'BUY 36 C',
      ]);
      expect(describeTrades(portfolio.rebalance({ lotSize: 1, minimumTradeValue: usd(50) }))).toEqual(['SELL 3 D', 'BUY 30 C']);
    });

    it('treats a zero minimum as no minimum', () => {
      const { portfolio } = scenario({ cash: 10, prices: { A: 1 }, targets: { A: 100 } });
      expect(describeTrades(portfolio.rebalance({ lotSize: 1, minimumTradeValue: usd(0) }))).toEqual(['BUY 10 A']);
    });
  });

  describe('options validation', () => {
    const { portfolio } = scenario({ cash: 10, prices: { A: 1 }, targets: { A: 100 } });

    it.each([0, -1, 'abc', Number.NaN])('rejects the lot size %j', (lotSize) => {
      expect(() => portfolio.rebalance({ lotSize })).toThrow(InvalidRebalanceOptionsError);
    });

    it('rejects a minimum trade value in another currency or below zero', () => {
      expect(() => portfolio.rebalance({ minimumTradeValue: Money.of(1, 'EUR') })).toThrow(InvalidRebalanceOptionsError);
      expect(() => portfolio.rebalance({ minimumTradeValue: usd(-1) })).toThrow(InvalidRebalanceOptionsError);
      expect(() => portfolio.rebalance({ minimumTradeValue: 5 as unknown as Money })).toThrow(
        InvalidRebalanceOptionsError,
      );
    });

    it('rejects a drift tolerance that is not a Weight', () => {
      expect(() => portfolio.rebalance({ driftTolerance: 0.05 as unknown as Weight })).toThrow(
        InvalidRebalanceOptionsError,
      );
    });
  });

  it('accepts a custom strategy (Strategy pattern)', () => {
    const sellEverything: RebalanceStrategy = {
      plan: (valuation) =>
        RebalancePlan.of(
          'REBALANCE',
          valuation,
          valuation.assets
            .filter((asset) => !asset.quantity.isZero())
            .map((asset) => Trade.sell(asset.stock, asset.quantity, asset.price)),
        ),
    };
    const { portfolio } = scenario({ prices: { A: 5 }, holdings: { A: 3 }, targets: { A: 100 } });
    const plan = portfolio.rebalance({}, sellEverything);
    expect(describeTrades(plan)).toEqual(['SELL 3 A']);
    expect(plan.cashAfter.equals(usd(15))).toBe(true);
  });

  it('refuses to build a plan that overspends or trades nothing', () => {
    const { portfolio } = scenario({ prices: { A: 5 }, targets: { A: 100 } });
    const valuation = portfolio.valuate();
    const stock = valuation.assets[0]!.stock;
    const price = valuation.assets[0]!.price;
    expect(() => RebalancePlan.of('REBALANCE', valuation, [Trade.buy(stock, price.amount, price)])).toThrow(/more cash/);
    expect(() => Trade.buy(stock, price.amount.minus(price.amount), price)).toThrow(/positive quantity/);
  });

  it('refuses to build a plan whose trades do not fit the valuation (a buggy custom strategy)', () => {
    const { market, portfolio } = scenario({
      prices: { META: '512.40', AAPL: '189.95' },
      holdings: { META: 30, AAPL: 20 },
      targets: { META: 40, AAPL: 60 },
    });
    const valuation = portfolio.valuate();
    const meta = market.stock('META');
    const aapl = market.stock('AAPL');
    const tsla = new InMemoryPriceSource().setPrice('TSLA', usd(1)).stock('TSLA');
    const one = new Decimal(1);
    const sellOneMeta = Trade.sell(meta, one, usd('512.40'));

    expect(() => Trade.buy(meta, new Decimal(10), usd(-5))).toThrow(InvalidPlanError);
    expect(() => RebalancePlan.of('BALANCED', valuation, [sellOneMeta])).toThrow(InvalidPlanError);
    expect(() => RebalancePlan.of('REBALANCE', valuation, [])).toThrow(InvalidPlanError);
    expect(() => RebalancePlan.of('REBALANCE', valuation, [sellOneMeta, Trade.buy(aapl, one, usd('0.01'))])).toThrow(
      /valuation priced it/,
    );
    expect(() => RebalancePlan.of('REBALANCE', valuation, [Trade.sell(meta, new Decimal(1000), usd('512.40'))])).toThrow(
      /only 30 are held/,
    );
    expect(() =>
      RebalancePlan.of('REBALANCE', valuation, [sellOneMeta, Trade.buy(meta, one, usd('512.40'))]),
    ).toThrow(/more than once/);
    expect(() => RebalancePlan.of('REBALANCE', valuation, [sellOneMeta, Trade.buy(tsla, one, usd(1))])).toThrow(
      /did not price/,
    );

    expect(describeTrades(RebalancePlan.of('REBALANCE', valuation, [sellOneMeta]))).toEqual(['SELL 1 META']);
  });

  it('fails with a coded error, not a crash, when amounts exceed the 50-digit working precision', () => {
    // Cash plus holdings needs 51 significant digits, so the total value rounds up to 11.
    const { portfolio } = scenario({ cash: `0.${'9'.repeat(49)}`, prices: { AA: 1 }, holdings: { AA: 10 }, targets: { AA: 100 } });
    const error = captureError(() => portfolio.rebalance({ lotSize: LotSize.WHOLE_SHARES }));
    expect(error).toBeInstanceOf(InvalidAmountError);
    expect((error as InvalidAmountError).code).toBe('INVALID_AMOUNT');
  });

  it('describes trades for humans', () => {
    const { portfolio } = scenario({ prices: { META: '512.4' }, holdings: { META: 3 }, targets: { META: 100 } });
    const sell = Trade.sell(portfolio.valuate().assets[0]!.stock, portfolio.quantityOf(portfolio.positions[0]!.ticker), usd('512.4'));
    expect(sell.toString()).toBe('SELL 3 META @ USD 512.40 = USD 1,537.20');
    expect(sell.notional.equals(usd('1537.2'))).toBe(true);
  });

  it('reports turnover and projected drift', () => {
    const { portfolio } = scenario({
      prices: { META: 500, AAPL: 200 },
      holdings: { META: 10, AAPL: 10 },
      targets: { META: 40, AAPL: 60 },
    });
    const plan = portfolio.rebalance();
    expect(plan.turnover.equals(usd(4400))).toBe(true);
    expect(plan.cashBefore.isZero()).toBe(true);
    expect(plan.valuation.maxAbsoluteDrift().greaterThan(plan.projectedMaxDrift)).toBe(true);
  });
});

function captureError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the action to throw');
}
