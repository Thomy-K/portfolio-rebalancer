import {
  Decimal,
  InMemoryPriceSource,
  LotSize,
  Money,
  Portfolio,
  PortfolioError,
  Position,
  type RebalancePlan,
  type Stock,
  TargetAllocation,
  Ticker,
  Weight,
} from '../../../src/index.js';
import { type HoldingRow, MAX_RESULT_LENGTH, type PortfolioDraft } from './draft.js';
import { parseAmount, parseAmountOrZero } from './numbers.js';

export const CURRENCY = 'USD';
const HUNDRED = new Decimal(100);

export interface RowIssues {
  ticker?: string;
  shares?: string;
  price?: string;
  target?: string;
}

/** What the table shows for a row, available even while other fields are invalid. */
export interface RowFigures {
  readonly value: Decimal | undefined;
  /** Share of the whole portfolio (cash included), as a fraction. */
  readonly weight: Decimal | undefined;
  readonly target: Decimal | undefined;
  /** weight − target, as a fraction (positive: overweight). */
  readonly drift: Decimal | undefined;
}

export interface Figures {
  readonly rows: ReadonlyMap<string, RowFigures>;
  readonly cash: Decimal | undefined;
  readonly cashWeight: Decimal | undefined;
  readonly total: Decimal | undefined;
  /** Sum of the targets, in percent. */
  readonly targetTotal: Decimal;
}

export interface FormIssues {
  cash?: string;
  targets?: string;
  tolerance?: string;
  minTrade?: string;
  /** An engine refusal that no single field explains. */
  general?: string;
}

export type Computation =
  | { readonly kind: 'empty'; readonly figures: Figures; readonly rowIssues: ReadonlyMap<string, RowIssues>; readonly formIssues: FormIssues }
  | { readonly kind: 'invalid'; readonly figures: Figures; readonly rowIssues: ReadonlyMap<string, RowIssues>; readonly formIssues: FormIssues }
  | {
      readonly kind: 'plan';
      readonly figures: Figures;
      readonly rowIssues: ReadonlyMap<string, RowIssues>;
      readonly formIssues: FormIssues;
      readonly portfolio: Portfolio;
      readonly plan: RebalancePlan;
      /** Engine ticker → the row it came from, to map trades back to the table. */
      readonly rowIdByTicker: ReadonlyMap<string, string>;
    };

interface ParsedRow {
  readonly row: HoldingRow;
  readonly ticker: Ticker | undefined;
  readonly shares: Decimal | undefined;
  readonly price: Decimal | undefined;
  readonly target: Decimal | undefined;
}

/** A row nobody has typed into yet: ignored, never an error. */
export function isBlankRow(row: HoldingRow): boolean {
  return [row.ticker, row.shares, row.price, row.target].every((value) => value.trim() === '');
}

/**
 * Turns the form into a plan, or into the list of what to fix.
 *
 * Every check the engine would make is made here first, per field, so the user
 * sees which cell is wrong instead of one exception message. The engine still
 * validates everything again: anything that slips through is reported as a
 * general issue, never a crash.
 */
export function compute(draft: PortfolioDraft): Computation {
  const rowIssues = new Map<string, RowIssues>();
  const formIssues: FormIssues = {};
  const parsed = draft.rows.filter((row) => !isBlankRow(row)).map((row) => parseRow(row, rowIssues));

  markDuplicates(parsed, rowIssues);

  const cash = parseAmountOrZero(draft.cash);
  if (cash === undefined) formIssues.cash = 'Enter an amount like 2500.00';

  const targetTotal = parsed.reduce((sum, { target }) => sum.plus(target ?? 0), new Decimal(0));
  const figures = computeFigures(parsed, cash, targetTotal);

  const tolerance = parseAmountOrZero(draft.tolerance);
  if (tolerance === undefined || tolerance.greaterThan(100)) formIssues.tolerance = 'Enter 0 to 100';
  const minTrade = parseAmountOrZero(draft.minTrade);
  if (minTrade === undefined) formIssues.minTrade = 'Enter an amount';

  const active = parsed.filter((entry) => isActive(entry));
  if (active.length === 0) return { kind: 'empty', figures, rowIssues, formIssues };

  if (!targetTotal.equals(HUNDRED)) {
    formIssues.targets = `Targets add up to ${targetTotal.toString()}%, not 100%`;
  }
  if (!targetTotal.isPositive() || targetTotal.isZero()) {
    formIssues.targets = 'Set a target for at least one stock';
  }

  const hasIssues = rowIssues.size > 0 || Object.keys(formIssues).length > 0;
  if (hasIssues || cash === undefined || tolerance === undefined || minTrade === undefined) {
    return { kind: 'invalid', figures, rowIssues, formIssues };
  }

  try {
    return { kind: 'plan', figures, rowIssues, formIssues, ...plan(active, cash, tolerance, minTrade, draft) };
  } catch (error) {
    if (!(error instanceof PortfolioError)) throw error;
    return { kind: 'invalid', figures, rowIssues, formIssues: { ...formIssues, general: error.message } };
  }
}

function parseRow(row: HoldingRow, rowIssues: Map<string, RowIssues>): ParsedRow {
  const issues: RowIssues = {};
  let ticker: Ticker | undefined;
  if (row.ticker.trim() === '') {
    issues.ticker = 'Enter a symbol';
  } else {
    try {
      ticker = Ticker(row.ticker);
    } catch {
      issues.ticker = 'Letters, digits, and . - / only';
    }
  }

  const shares = parseAmountOrZero(row.shares);
  if (shares === undefined) issues.shares = 'Enter a number of shares';

  const target = parseAmountOrZero(row.target);
  if (target === undefined) issues.target = 'Enter a percent';
  else if (target.greaterThan(100)) issues.target = 'At most 100%';

  // A price only matters for a stock that is held or wanted.
  const needsPrice = (shares !== undefined && !shares.isZero()) || (target !== undefined && !target.isZero());
  const price = row.price.trim() === '' ? undefined : parseAmount(row.price);
  if (row.price.trim() !== '' && price === undefined) issues.price = 'Enter a price';
  else if (price?.isZero()) issues.price = 'Price must be above 0';
  else if (needsPrice && price === undefined) issues.price = 'Price needed';

  if (Object.keys(issues).length > 0) rowIssues.set(row.id, issues);
  return { row, ticker, shares, price: price?.isZero() ? undefined : price, target };
}

function markDuplicates(parsed: readonly ParsedRow[], rowIssues: Map<string, RowIssues>): void {
  const seen = new Set<string>();
  for (const { row, ticker } of parsed) {
    if (ticker === undefined) continue;
    if (seen.has(ticker)) rowIssues.set(row.id, { ...rowIssues.get(row.id), ticker: `${ticker} is listed twice` });
    seen.add(ticker);
  }
}

/** Held or targeted: the rows the engine needs to see. */
function isActive({ shares, target }: ParsedRow): boolean {
  return (shares !== undefined && !shares.isZero()) || (target !== undefined && !target.isZero());
}

function computeFigures(parsed: readonly ParsedRow[], cash: Decimal | undefined, targetTotal: Decimal): Figures {
  const values = new Map<string, Decimal | undefined>();
  for (const { row, shares, price } of parsed) {
    values.set(row.id, shares !== undefined && (shares.isZero() || price !== undefined) ? shares.times(price ?? 0) : undefined);
  }
  const known = [...values.values()];
  const total =
    cash !== undefined && known.every((value) => value !== undefined)
      ? known.reduce<Decimal>((sum, value) => sum.plus(value ?? 0), cash)
      : undefined;
  const share = (value: Decimal | undefined) =>
    value === undefined || total === undefined || total.isZero() ? undefined : value.dividedBy(total);

  const rows = new Map<string, RowFigures>();
  for (const { row, target } of parsed) {
    const value = values.get(row.id);
    const weight = share(value);
    const targetFraction = target?.dividedBy(100);
    rows.set(row.id, {
      value,
      weight,
      target: targetFraction,
      drift: weight !== undefined && targetFraction !== undefined ? weight.minus(targetFraction) : undefined,
    });
  }
  return { rows, cash, cashWeight: share(cash), total, targetTotal };
}

function plan(
  active: readonly ParsedRow[],
  cash: Decimal,
  tolerance: Decimal,
  minTrade: Decimal,
  draft: PortfolioDraft,
): { portfolio: Portfolio; plan: RebalancePlan; rowIdByTicker: Map<string, string> } {
  const market = new InMemoryPriceSource();
  const stocks = new Map<Ticker, Stock>();
  const rowIdByTicker = new Map<string, string>();
  for (const { row, ticker, price } of active) {
    // Validation above guarantees both for every active row.
    if (ticker === undefined || price === undefined) continue;
    market.setPrice(ticker, Money.of(price, CURRENCY));
    stocks.set(ticker, market.stock(ticker));
    rowIdByTicker.set(ticker, row.id);
  }
  const stockOf = (ticker: Ticker | undefined): Stock => {
    const stock = ticker === undefined ? undefined : stocks.get(ticker);
    if (stock === undefined) throw new Error(`No stock for ${String(ticker)}`);
    return stock;
  };

  const portfolio = Portfolio.create({
    currency: CURRENCY,
    cash: Money.of(cash, CURRENCY),
    positions: active
      .filter(({ shares }) => shares !== undefined && !shares.isZero())
      .map(({ ticker, shares }) => Position.of(stockOf(ticker), shares ?? 0)),
    allocation: TargetAllocation.of(
      active
        .filter(({ target }) => target !== undefined && !target.isZero())
        .map(({ ticker, target }) => [stockOf(ticker), Weight.percent(target ?? 0)] as const),
    ),
  });

  const rebalancePlan = portfolio.rebalance({
    lotSize: draft.lot === 'whole' ? LotSize.WHOLE_SHARES : LotSize.FRACTIONAL,
    driftTolerance: Weight.percent(tolerance),
    ...(minTrade.isZero() ? {} : { minimumTradeValue: Money.of(minTrade, CURRENCY) }),
  });
  return { portfolio, plan: rebalancePlan, rowIdByTicker };
}

/**
 * The draft after executing a plan at its prices: new share counts and cash,
 * everything else (prices, targets, options) untouched. Goes through
 * `Portfolio.apply`, which refuses a plan that no longer fits.
 *
 * Values are written exactly, in plain notation (never `1e+31`), so the form
 * and storage read back what the engine computed. Cash keeps at least cents.
 */
export function applyPlan(draft: PortfolioDraft, computation: Extract<Computation, { kind: 'plan' }>): PortfolioDraft {
  const after = computation.portfolio.apply(computation.plan);
  const quantity = new Map<string, string>();
  for (const [ticker, rowId] of computation.rowIdByTicker) {
    quantity.set(rowId, exactText(after.quantityOf(Ticker(ticker))));
  }
  const cash = after.cash.amount;
  return {
    ...draft,
    cash: exactText(cash, Math.max(2, cash.decimalPlaces())),
    rows: draft.rows.map((row) => {
      const shares = quantity.get(row.id);
      return shares === undefined ? row : { ...row, shares };
    }),
  };
}

/** Thrown when a result is too long to keep; the form is left as it was. */
export class ResultTooPreciseError extends RangeError {}

function exactText(value: Decimal, decimals = value.decimalPlaces()): string {
  const text = value.toFixed(decimals);
  if (text.length > MAX_RESULT_LENGTH) throw new ResultTooPreciseError(`${text.length} characters`);
  return text;
}
