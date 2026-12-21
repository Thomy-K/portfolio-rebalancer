import {
  type HoldingRow,
  type LotChoice,
  MAX_INPUT_LENGTH,
  MAX_RESULT_LENGTH,
  MAX_ROWS,
  type PortfolioDraft,
  newRowId,
  sampleDraft,
} from './draft.js';

/**
 * The portfolio lives in the browser (localStorage), versioned so a future
 * format can migrate old data instead of misreading it. Anything that does not
 * match the expected shape exactly is rejected as a whole: half-loading a
 * corrupted portfolio would show wrong numbers, which is worse than starting over.
 */
const STORAGE_KEY = 'trim.portfolio';
const BACKUP_KEY = 'trim.portfolio.unreadable';
const VERSION = 1;

interface Stored {
  readonly version: typeof VERSION;
  readonly draft: PortfolioDraft;
}

export type LoadResult =
  | { readonly kind: 'saved'; readonly draft: PortfolioDraft }
  | { readonly kind: 'first-run'; readonly draft: PortfolioDraft }
  | { readonly kind: 'unreadable'; readonly draft: PortfolioDraft };

export function load(storage: Storage | undefined = safeLocalStorage()): LoadResult {
  const raw = storage?.getItem(STORAGE_KEY) ?? null;
  if (raw === null) return { kind: 'first-run', draft: sampleDraft() };
  const draft = parsePortfolio(raw);
  if (draft !== undefined) return { kind: 'saved', draft };
  // The sample is about to be saved over it: keep the unreadable copy aside, once.
  try {
    if (storage?.getItem(BACKUP_KEY) === null) storage.setItem(BACKUP_KEY, raw);
  } catch {
    // Nowhere to keep it; the notice still tells the user.
  }
  return { kind: 'unreadable', draft: sampleDraft() };
}

/** Returns false when the browser refuses (private mode, quota): the app keeps working, unsaved. */
export function save(draft: PortfolioDraft, storage: Storage | undefined = safeLocalStorage()): boolean {
  if (storage === undefined) return false;
  try {
    storage.setItem(STORAGE_KEY, serialize(draft));
    return true;
  } catch {
    return false;
  }
}

export function serialize(draft: PortfolioDraft): string {
  const stored: Stored = { version: VERSION, draft };
  return JSON.stringify(stored, null, 2);
}

/** Reads a saved or exported portfolio; undefined when it is not one. */
export function parsePortfolio(text: string): PortfolioDraft | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(data) || data.version !== VERSION || !isRecord(data.draft)) return undefined;
  const { cash, rows, lot, tolerance, minTrade } = data.draft;
  if (!isResult(cash) || !isField(tolerance) || !isField(minTrade) || !isLot(lot)) return undefined;
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) return undefined;

  const parsedRows: HoldingRow[] = [];
  const ids = new Set<string>();
  for (const row of rows) {
    const parsed = parseRow(row);
    if (parsed === undefined) return undefined;
    // Ids key React rows; a hand-edited file could repeat one.
    const id = ids.has(parsed.id) ? newRowId() : parsed.id;
    ids.add(id);
    parsedRows.push({ ...parsed, id });
  }
  return { cash, rows: parsedRows, lot, tolerance, minTrade };
}

function parseRow(row: unknown): HoldingRow | undefined {
  if (!isRecord(row)) return undefined;
  const { id, ticker, shares, price, priceSource, priceAt, target } = row;
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) return undefined;
  if (!isField(ticker) || !isResult(shares) || !isField(price) || !isField(target)) return undefined;
  if (priceSource !== 'live' && priceSource !== 'manual') return undefined;
  if (priceAt !== null && !(typeof priceAt === 'number' && Number.isFinite(priceAt))) return undefined;
  return { id, ticker, shares, price, priceSource, priceAt, target };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isField(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_INPUT_LENGTH;
}

/** Cash and shares: typed (up to 20 characters) or written by "Mark as placed" (longer). */
function isResult(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_RESULT_LENGTH;
}

function isLot(value: unknown): value is LotChoice {
  return value === 'whole' || value === 'fractional';
}

/** Some browsers throw on merely reading `localStorage` (blocked storage). */
function safeLocalStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
