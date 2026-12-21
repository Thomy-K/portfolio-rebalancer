import { type HoldingRow, MAX_ROWS, type PortfolioDraft, emptyRow } from './draft.js';
import type { Quote } from './quotes.js';

/**
 * The app state and every way it can change, as one pure reducer, so each
 * change is testable without a browser. One level of undo covers the actions
 * that replace a lot at once (mark as executed, load sample, start empty,
 * import, remove a row).
 */
export interface AppState {
  readonly draft: PortfolioDraft;
  readonly undo: { readonly draft: PortfolioDraft; readonly label: string } | null;
}

export type RowField = 'ticker' | 'shares' | 'price' | 'target';

export type Action =
  | { readonly type: 'edit-row'; readonly id: string; readonly field: RowField; readonly value: string }
  | { readonly type: 'edit'; readonly field: 'cash' | 'tolerance' | 'minTrade'; readonly value: string }
  | { readonly type: 'set-lot'; readonly lot: PortfolioDraft['lot'] }
  | { readonly type: 'add-row' }
  | { readonly type: 'remove-row'; readonly id: string }
  | { readonly type: 'replace'; readonly draft: PortfolioDraft; readonly label: string }
  | { readonly type: 'undo' }
  | { readonly type: 'dismiss-undo' }
  | {
      readonly type: 'prices';
      readonly quotes: ReadonlyMap<string, Quote>;
      /** Each row's price when the fetch started: a price edited since then is the user's and wins. */
      readonly priceAtRequest: ReadonlyMap<string, string>;
    };

export function reducer(state: AppState, action: Action): AppState {
  const { draft } = state;
  switch (action.type) {
    case 'edit-row':
      return {
        undo: null,
        draft: {
          ...draft,
          rows: draft.rows.map((row) => (row.id === action.id ? editRow(row, action.field, action.value) : row)),
        },
      };
    case 'edit':
      return { undo: null, draft: { ...draft, [action.field]: action.value } };
    case 'set-lot':
      return { undo: null, draft: { ...draft, lot: action.lot } };
    case 'add-row':
      if (draft.rows.length >= MAX_ROWS) return state;
      return { undo: null, draft: { ...draft, rows: [...draft.rows, emptyRow()] } };
    case 'remove-row': {
      const removed = draft.rows.find((row) => row.id === action.id);
      if (removed === undefined) return state;
      const rows = draft.rows.filter((row) => row.id !== action.id);
      const name = removed.ticker.trim().toUpperCase() || 'row';
      return {
        draft: { ...draft, rows: rows.length === 0 ? [emptyRow()] : rows },
        undo: { draft, label: `Removed ${name}` },
      };
    }
    case 'replace':
      return { draft: action.draft, undo: { draft, label: action.label } };
    case 'undo':
      return state.undo === null ? state : { draft: state.undo.draft, undo: null };
    case 'dismiss-undo':
      return { ...state, undo: null };
    case 'prices':
      return { ...state, draft: { ...draft, rows: draft.rows.map((row) => withQuote(row, action)) } };
  }
}

function editRow(row: HoldingRow, field: RowField, value: string): HoldingRow {
  // A typed price is the user's own: it stops being "live".
  if (field === 'price') return { ...row, price: value, priceSource: 'manual', priceAt: null };
  return { ...row, [field]: value };
}

function withQuote(row: HoldingRow, { quotes, priceAtRequest }: Extract<Action, { type: 'prices' }>): HoldingRow {
  const quote = quotes.get(row.ticker.trim().toUpperCase());
  if (quote === undefined || !quote.ok) return row;
  if (!priceAtRequest.has(row.id) || priceAtRequest.get(row.id) !== row.price) return row;
  return { ...row, price: quote.price, priceSource: 'live', priceAt: quote.at };
}
