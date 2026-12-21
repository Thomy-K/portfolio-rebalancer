import { compareTickers } from '../domain/ticker.js';
import type { AssetValuation, PortfolioValuation } from '../domain/valuation.js';
import { Decimal, ONE, ZERO, sum } from '../shared/decimal.js';
import { InvalidAmountError } from '../shared/errors.js';
import { RebalancePlan } from './rebalance-plan.js';
import type { ResolvedRebalanceOptions } from './rebalance-options.js';
import type { RebalanceStrategy } from './rebalance-strategy.js';
import { Trade } from './trade.js';

/**
 * Rebalances a portfolio straight to its target weights, in tradable lots,
 * without ever spending cash it does not have.
 *
 * ## The idea
 *
 * With unlimited divisibility the answer is one line per stock:
 *
 *     ideal quantity = target weight × total value ÷ price
 *
 * Real brokers trade in lots (whole shares, or 0.000001 shares), so the ideal
 * quantity usually cannot be hit exactly. Rounding each stock on its own is not
 * enough: rounded buys can add up to more cash than the rounded sells raise.
 * So the plan is built in four small, separately testable steps on a mutable
 * draft, each one keeping a clear invariant:
 *
 * 1. **Move toward targets** – trade as many whole lots as possible *without
 *    crossing* the ideal quantity. Every stock ends up within one lot of its
 *    ideal. Stocks with a 0% target are sold in full (even an odd fraction).
 * 2. **Pay for the buys** – if those buys cost more than the sells raised, there
 *    are two ways out: *sell more* (one more lot of the most overweight stock,
 *    until cash is non-negative) or *buy less* (trim buys, least underweight
 *    first). Neither always wins: selling one more lot of a pricey stock to fund
 *    a small buy can leave far more idle cash than the gap it closes. So both
 *    drafts are built and the one closer to target is kept (see below).
 * 3. **Invest spare cash** – while cash is left, buy the most underweight stock
 *    that cash can afford, as many lots as close its gap (or, for a stock step 2
 *    sold out of an odd remainder, buy back just that remainder, so trades stay
 *    whole lots).
 * 4. **Drop dust trades** – remove trades below the minimum trade value, then
 *    shrink buys if removing small sells left the plan short of cash.
 *
 * The plan keeps whichever draft ends closest to target, measured as the total
 * gap in money, cash included (`|cash| + Σ |surplus|`). Doing nothing competes
 * too, so a plan is never further from target than the portfolio already is,
 * e.g. when dust filtering leaves a sell whose only purpose was to fund buys
 * that were dropped. Ties keep the "sell more" draft.
 *
 * ## Why it is correct (and terminates)
 *
 * Call `surplus = value held − target value` for each stock. The surpluses always
 * add up to minus the cash (`Σ surplus = −cash`), because the targets add up to
 * the total value. After step 1 every surplus is smaller than one lot.
 *
 * - "Sell more" runs only while cash < 0, i.e. while the surpluses add up to
 *   something positive, so an overweight stock to sell always exists. Selling one
 *   lot of it makes its surplus negative, so each stock is sold at most once:
 *   ≤ n rounds.
 * - "Buy less" always succeeds: with every buy trimmed away, cash is what we
 *   started with plus what the sells raise, which is never negative.
 * - Step 3 buys either every lot the stock's gap needs, which flips it to a
 *   surplus, or every lot cash affords, after which it can afford no more; so
 *   each stock is bought at most once: ≤ n rounds. Buying back an odd remainder
 *   step 2 sold restores a quantity that was overweight (that is why step 2 sold
 *   it), so it flips to a surplus too.
 * - Running the plan twice gives no new trades (without a minimum trade value):
 *   after one plan no stock is a lot or more above its ideal, and no affordable
 *   underweight stock is left. Step 4 breaks this on purpose: dropping dust can
 *   strand cash or leave a gap that a later run may act on.
 *
 * Counting leftover cash as off-target is what makes step 3 always worthwhile:
 * a lot bought with idle cash lowers the total distance from target (cash
 * included) by twice the stock's deficit, even if it overshoots that stock.
 */
export class TargetWeightRebalancer implements RebalanceStrategy {
  plan(valuation: PortfolioValuation, options: ResolvedRebalanceOptions): RebalancePlan {
    if (valuation.isEmpty()) return RebalancePlan.of('EMPTY_PORTFOLIO', valuation);

    const drift = valuation.maxAbsoluteDrift();
    if (drift.isZero()) return RebalancePlan.of('BALANCED', valuation);
    if (drift.lessThanOrEqualTo(options.driftTolerance.fraction)) {
      return RebalancePlan.of('WITHIN_TOLERANCE', valuation);
    }

    const draft = closestToTarget([
      buildDraft(valuation, options, raiseMissingCash),
      buildDraft(valuation, options, trimBuysToFit),
      Draft.from(valuation, options.lotSize), // trading nothing at all
    ]);

    const trades = draft.trades();
    if (trades.length > 0) return RebalancePlan.of('REBALANCE', valuation, trades);
    return RebalancePlan.of(this.onlyDustLeft(valuation, options) ? 'BELOW_MINIMUM_TRADE' : 'BALANCED', valuation);
  }

  /** True when trades would help, but every one of them is below the minimum trade value. */
  private onlyDustLeft(valuation: PortfolioValuation, options: ResolvedRebalanceOptions): boolean {
    if (options.minimumTradeValue === undefined) return false;
    return this.plan(valuation, { ...options, minimumTradeValue: undefined }).requiresTrading;
  }
}

// ---------------------------------------------------------------------------
// The draft: the plan under construction. Amounts are plain Decimals in the
// valuation currency (already validated), which keeps the arithmetic readable.
// ---------------------------------------------------------------------------

class DraftLine {
  /** The quantity the plan currently intends to hold. Steps mutate only this. */
  quantity: Decimal;

  readonly price: Decimal;
  readonly targetValue: Decimal;
  /** Cash moved by trading one lot. */
  readonly lotValue: Decimal;

  constructor(
    readonly asset: AssetValuation,
    readonly lotSize: Decimal,
    totalValue: Decimal,
  ) {
    this.quantity = asset.quantity;
    this.price = asset.price.amount;
    this.targetValue = asset.targetWeight.fraction.times(totalValue);
    this.lotValue = lotSize.times(this.price);
  }

  get isTargeted(): boolean {
    return !this.asset.targetWeight.isZero();
  }

  /** Value above target (positive = overweight, negative = underweight). */
  get surplus(): Decimal {
    return this.quantity.times(this.price).minus(this.targetValue);
  }

  /** Signed change in shares: positive buys, negative sells. */
  get change(): Decimal {
    return this.quantity.minus(this.asset.quantity);
  }

  /** Signed cash consumed by the change: positive for a buy, negative for a sell. */
  get cost(): Decimal {
    return this.change.times(this.price);
  }

  /**
   * The smallest legal increase from the current quantity: one lot, except on a
   * line that step 2 sold out of an odd remainder (say 5.5 shares with whole-share
   * lots). The only legal quantity between zero and one lot there is that remainder,
   * so climbing back means restoring it; adding a full lot on top of zero would make
   * the net trade neither whole lots nor a full exit.
   */
  get nextStepUp(): Decimal {
    if (!this.quantity.isZero()) return this.lotSize;
    const remainder = this.asset.quantity.mod(this.lotSize);
    return remainder.isZero() ? this.lotSize : remainder;
  }

  /** Lots this line trades (always a whole number, except for a full liquidation). */
  get lotsTraded(): Decimal {
    return this.change.abs().dividedBy(this.lotSize);
  }
}

class Draft {
  private constructor(
    readonly lines: readonly DraftLine[],
    private readonly startingCash: Decimal,
  ) {}

  static from(valuation: PortfolioValuation, lotSize: Decimal): Draft {
    const total = valuation.totalValue.amount;
    return new Draft(
      valuation.assets.map((asset) => new DraftLine(asset, lotSize, total)),
      valuation.cash.amount,
    );
  }

  /** Cash left if the draft were executed as it stands. */
  get cash(): Decimal {
    return this.startingCash.minus(sum(this.lines.map((line) => line.cost)));
  }

  /**
   * Total gap from target in money, cash included: `|cash| + Σ |surplus|`.
   * Idle cash counts because its target is 0%. Smaller is better.
   */
  get distance(): Decimal {
    return this.cash.abs().plus(sum(this.lines.map((line) => line.surplus.abs())));
  }

  trades(): Trade[] {
    return this.lines
      .filter((line) => !line.change.isZero())
      .map(({ asset, change }) =>
        change.isPositive()
          ? Trade.buy(asset.stock, change, asset.price)
          : Trade.sell(asset.stock, change.negated(), asset.price),
      );
  }
}

// ---------------------------------------------------------------------------
// The four steps.
// ---------------------------------------------------------------------------

/** Runs the four steps, paying for step 1's buys with the given step 2. */
function buildDraft(
  valuation: PortfolioValuation,
  options: ResolvedRebalanceOptions,
  payForBuys: (draft: Draft) => void,
): Draft {
  const draft = Draft.from(valuation, options.lotSize);
  moveTowardTargets(draft);
  payForBuys(draft);
  investSpareCash(draft);
  if (options.minimumTradeValue !== undefined) {
    dropDustTrades(draft, options.minimumTradeValue.amount);
  }
  return draft;
}

/** The draft with the smallest distance from target; ties go to the earliest one. */
function closestToTarget(drafts: readonly Draft[]): Draft {
  return drafts.reduce((best, draft) => (draft.distance.lessThan(best.distance) ? draft : best));
}

/** Step 1: trade whole lots toward each ideal quantity, never crossing it. */
function moveTowardTargets(draft: Draft): void {
  for (const line of draft.lines) {
    if (!line.isTargeted) {
      line.quantity = ZERO; // not wanted at all: sell everything, odd fractions included
      continue;
    }
    const idealQuantity = line.targetValue.dividedBy(line.price);
    const lots = idealQuantity.minus(line.asset.quantity).dividedBy(line.lotSize).truncated();
    line.quantity = Decimal.max(ZERO, line.asset.quantity.plus(lots.times(line.lotSize)));
  }
}

/** Step 2, "sell more": while the draft spends more than it has, sell a lot of the most overweight stock. */
function raiseMissingCash(draft: Draft): void {
  for (let round = 0; draft.cash.isNegative(); round++) {
    assertBounded(round, draft, 'raiseMissingCash');
    const mostOverweight = pickLargest(
      draft.lines.filter((line) => line.surplus.isPositive() && !line.surplus.isZero()),
      (line) => line.surplus,
    );
    if (mostOverweight === undefined) {
      // With exact arithmetic `Σ surplus = −cash` makes this unreachable; it fires only
      // when inputs carry more digits than the working precision can add up exactly.
      throw new InvalidAmountError(
        'The amounts carry more digits than the 50-digit working precision, so cash cannot be balanced exactly',
      );
    }
    mostOverweight.quantity = Decimal.max(ZERO, mostOverweight.quantity.minus(mostOverweight.lotSize));
  }
}

/**
 * Step 3: while cash can buy the next step of an underweight stock, buy the most
 * underweight one: as many lots as close its gap, or as cash affords. After step 1
 * every gap is under a lot, so that is one lot; only after "buy less" trimmed a buy
 * can a gap span several lots.
 */
function investSpareCash(draft: Draft): void {
  for (let round = 0; ; round++) {
    assertBounded(round, draft, 'investSpareCash');
    const cash = draft.cash;
    const mostUnderweight = pickLargest(
      draft.lines.filter(
        (line) =>
          line.isTargeted && line.surplus.isNegative() && line.nextStepUp.times(line.price).lessThanOrEqualTo(cash),
      ),
      (line) => line.surplus.negated(),
    );
    if (mostUnderweight === undefined) return;
    const step = mostUnderweight.nextStepUp;
    const lots = step.equals(mostUnderweight.lotSize)
      ? Decimal.min(
          mostUnderweight.surplus.negated().dividedBy(mostUnderweight.lotValue).ceil(),
          cash.dividedToIntegerBy(mostUnderweight.lotValue),
        )
      : ONE;
    mostUnderweight.quantity = mostUnderweight.quantity.plus(lots.times(step));
  }
}

/**
 * Step 4: a trade smaller than the minimum is not worth its fees, so it is
 * dropped. Dropping a small *sell* removes cash the buys were counting on, so
 * buys are then trimmed (see `trimBuysToFit`). This can leave a sell whose only
 * purpose was to fund buys that were dropped; such a draft only parks cash, and
 * the final comparison never keeps a draft further from target than trading
 * nothing.
 */
function dropDustTrades(draft: Draft, minimumTradeValue: Decimal): void {
  const isDust = (line: DraftLine): boolean => line.cost.abs().lessThan(minimumTradeValue);

  for (const line of draft.lines) {
    if (!line.change.isZero() && isDust(line)) line.quantity = line.asset.quantity;
  }
  trimBuysToFit(draft, isDust);
}

/**
 * Step 2, "buy less" (also the end of step 4): while the draft spends more than it
 * has, trim buys, least underweight stock first, until the plan is affordable
 * again; a buy trimmed into dust is dropped entirely. Trimming always succeeds:
 * with every buy gone, cash is what we started with plus whatever the sells
 * raise, which is never negative.
 */
function trimBuysToFit(draft: Draft, isDust: (line: DraftLine) => boolean = () => false): void {
  const buysLeastUnderweightFirst = draft.lines
    .filter((line) => line.change.isPositive() && !line.change.isZero())
    .sort((a, b) => b.surplus.comparedTo(a.surplus) || compareTickers(a.asset.ticker, b.asset.ticker));

  for (const buy of buysLeastUnderweightFirst) {
    const shortfall = draft.cash.negated();
    if (!shortfall.isPositive() || shortfall.isZero()) return;

    const lotsToCut = Decimal.min(buy.lotsTraded, shortfall.dividedBy(buy.lotValue).ceil());
    buy.quantity = buy.quantity.minus(lotsToCut.times(buy.lotSize));
    if (!buy.change.isZero() && isDust(buy)) buy.quantity = buy.asset.quantity;
  }
}

// ---------------------------------------------------------------------------
// Helpers.
// ---------------------------------------------------------------------------

/** The item with the largest score; ties go to the alphabetically first ticker, for determinism. */
function pickLargest(lines: readonly DraftLine[], score: (line: DraftLine) => Decimal): DraftLine | undefined {
  let best: DraftLine | undefined;
  for (const line of lines) {
    if (best === undefined) {
      best = line;
      continue;
    }
    const comparison = score(line).comparedTo(score(best));
    if (comparison > 0 || (comparison === 0 && compareTickers(line.asset.ticker, best.asset.ticker) < 0)) {
      best = line;
    }
  }
  return best;
}

/**
 * Steps 2 and 3 provably take at most one round per stock (see the class docs).
 * This guard turns a would-be infinite loop into a loud error if that proof is
 * ever broken by a future change.
 */
function assertBounded(round: number, draft: Draft, step: string): void {
  if (round > draft.lines.length) {
    throw new Error(`Invariant broken: ${step} did not converge in ${draft.lines.length} rounds`);
  }
}
