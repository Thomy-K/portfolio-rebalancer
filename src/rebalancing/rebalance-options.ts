import { Money, type Currency } from '../domain/money.js';
import { Weight } from '../domain/weight.js';
import { Decimal, type DecimalLike, parseDecimal } from '../shared/decimal.js';
import { InvalidRebalanceOptionsError } from '../shared/errors.js';

/** Common lot sizes. Any positive decimal works (e.g. `'0.001'`, or `100` for board lots). */
export const LotSize = {
  /** Only whole shares can be traded. */
  WHOLE_SHARES: '1',
  /** Fractional shares down to one millionth, the precision most retail brokers offer. */
  FRACTIONAL: '0.000001',
} as const;

/** How the caller wants the portfolio rebalanced. Every option has a sensible default. */
export interface RebalanceOptions {
  /**
   * The smallest quantity that can be traded. Every buy and sell is a whole
   * number of lots, except selling an entire position, which is always allowed.
   * Default: {@link LotSize.FRACTIONAL}.
   */
  readonly lotSize?: DecimalLike;
  /**
   * Do nothing while every stock (and cash) is within this distance of its target,
   * measured in percentage points: with 5%, a 40% target may float between 35% and
   * 45%. Avoids paying commissions to fix noise. Default: 0% (always rebalance).
   */
  readonly driftTolerance?: Weight;
  /**
   * Trades worth less than this are not worth their fees and are dropped from the
   * plan. Default: no minimum.
   */
  readonly minimumTradeValue?: Money;
}

/** The options after defaults and validation: what the strategies actually read. */
export interface ResolvedRebalanceOptions {
  readonly lotSize: Decimal;
  readonly driftTolerance: Weight;
  readonly minimumTradeValue: Money | undefined;
}

export function resolveRebalanceOptions(options: RebalanceOptions, currency: Currency): ResolvedRebalanceOptions {
  return Object.freeze({
    lotSize: resolveLotSize(options.lotSize ?? LotSize.FRACTIONAL),
    driftTolerance: resolveDriftTolerance(options.driftTolerance),
    minimumTradeValue: resolveMinimumTradeValue(options.minimumTradeValue, currency),
  });
}

function resolveLotSize(raw: DecimalLike): Decimal {
  const lotSize = parseDecimal(raw);
  if (lotSize === undefined || !lotSize.isPositive() || lotSize.isZero()) {
    throw new InvalidRebalanceOptionsError(`The lot size must be a positive number, got "${String(raw)}"`);
  }
  return lotSize;
}

function resolveDriftTolerance(tolerance: Weight | undefined): Weight {
  if (tolerance === undefined) return Weight.ZERO;
  if (!(tolerance instanceof Weight)) {
    throw new InvalidRebalanceOptionsError('The drift tolerance must be a Weight, e.g. Weight.percent(5)');
  }
  return tolerance;
}

function resolveMinimumTradeValue(minimum: Money | undefined, currency: Currency): Money | undefined {
  if (minimum === undefined) return undefined;
  if (!(minimum instanceof Money)) {
    throw new InvalidRebalanceOptionsError('The minimum trade value must be Money, e.g. Money.of(10, "USD")');
  }
  if (minimum.currency !== currency) {
    throw new InvalidRebalanceOptionsError(
      `The minimum trade value is in ${minimum.currency} but the portfolio is in ${currency}`,
    );
  }
  if (minimum.isNegative()) {
    throw new InvalidRebalanceOptionsError('The minimum trade value cannot be negative');
  }
  return minimum.isZero() ? undefined : minimum;
}

