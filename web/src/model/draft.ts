/**
 * What the user is editing: plain strings, exactly as typed.
 *
 * The engine's value objects refuse invalid input, which is right for the
 * engine but wrong for a form: "12." or an empty field are normal halfway
 * states while someone types. So the form keeps raw text, and `compute.ts`
 * turns it into engine objects (or field errors) on every change.
 */
export type LotChoice = 'whole' | 'fractional';

/** Where a price came from: fetched (with the market time it refers to) or typed by hand. */
export type PriceSource = 'live' | 'manual';

export interface HoldingRow {
  readonly id: string;
  readonly ticker: string;
  readonly shares: string;
  readonly price: string;
  readonly priceSource: PriceSource;
  /** Market time of a live price, in ms since the epoch; null for manual prices. */
  readonly priceAt: number | null;
  /** Target weight in percent, e.g. "40" for 40%. */
  readonly target: string;
}

export interface PortfolioDraft {
  readonly cash: string;
  readonly rows: readonly HoldingRow[];
  readonly lot: LotChoice;
  /** Drift tolerance in percentage points. */
  readonly tolerance: string;
  /** Minimum trade value in dollars. */
  readonly minTrade: string;
}

/** Inputs are capped so nobody can type a number past the engine's 50-digit precision. */
export const MAX_INPUT_LENGTH = 20;
/**
 * Cash and share counts written by "Mark as placed" keep the engine's exact
 * result, which can be longer than anything typed (a 6-decimal lot times a
 * many-decimal price). Storage accepts them up to this length.
 */
export const MAX_RESULT_LENGTH = 64;
export const MAX_ROWS = 100;

export function newRowId(): string {
  return crypto.randomUUID();
}

export function emptyRow(): HoldingRow {
  return { id: newRowId(), ticker: '', shares: '', price: '', priceSource: 'manual', priceAt: null, target: '' };
}

export function emptyDraft(): PortfolioDraft {
  return { cash: '', rows: [emptyRow()], lot: 'whole', tolerance: '', minTrade: '' };
}

/**
 * Whether a draft is still the sample: same stocks and targets in the same
 * order. Prices, shares and cash may have moved (a refresh, "Mark as placed"),
 * the holdings are still made up.
 */
export function looksLikeSample(draft: PortfolioDraft): boolean {
  const sample = sampleDraft().rows;
  return (
    draft.rows.length === sample.length &&
    draft.rows.every((row, i) => row.ticker === sample[i]?.ticker && row.target === sample[i]?.target)
  );
}

/**
 * The first-run portfolio. Prices are typed-in sample values (marked manual),
 * so the app works offline; "Refresh prices" replaces them with live ones.
 * TSLA is held but not targeted, to show a full exit.
 */
export function sampleDraft(): PortfolioDraft {
  const row = (ticker: string, shares: string, price: string, target: string): HoldingRow => ({
    id: newRowId(),
    ticker,
    shares,
    price,
    priceSource: 'manual',
    priceAt: null,
    target,
  });
  return {
    cash: '2500',
    rows: [
      row('AAPL', '42', '189.95', '30'),
      row('META', '30', '512.40', '25'),
      row('MSFT', '12', '415.20', '25'),
      row('NVDA', '20', '128.10', '20'),
      row('TSLA', '8', '242.75', '0'),
    ],
    lot: 'whole',
    tolerance: '',
    minTrade: '',
  };
}
