import { describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { ResultTooPreciseError, applyPlan, compute } from '../src/model/compute.js';
import { type HoldingRow, type PortfolioDraft, emptyDraft, sampleDraft } from '../src/model/draft.js';
import * as format from '../src/model/format.js';
import { parseAmount } from '../src/model/numbers.js';
import { load, parsePortfolio, serialize } from '../src/model/storage.js';
import { type AppState, reducer } from '../src/model/store.js';

let ids = 0;
const row = (ticker: string, shares: string, price: string, target: string): HoldingRow => ({
  id: `r${++ids}`,
  ticker,
  shares,
  price,
  priceSource: 'manual',
  priceAt: null,
  target,
});
const draft = (rows: HoldingRow[], extra: Partial<PortfolioDraft> = {}): PortfolioDraft => ({
  cash: '0',
  rows,
  lot: 'whole',
  tolerance: '',
  minTrade: '',
  ...extra,
});
const orders = (result: ReturnType<typeof compute>) =>
  result.kind === 'plan' ? result.plan.trades.map((trade) => trade.toString().split(' @')[0]) : result.kind;

describe('parseAmount', () => {
  it.each(['0,250', '000,500', '0,5'])('reads %j as a decimal comma and refuses it', (raw) => {
    expect(parseAmount(raw)).toBeUndefined();
  });

  it.each([
    ['12', '12'],
    ['12.5', '12.5'],
    ['.5', '0.5'],
    ['12.', '12'],
    ['1,234.50', '1234.5'],
    [' 7 ', '7'],
  ])('reads %j as %s', (raw, expected) => {
    expect(parseAmount(raw)?.toString()).toBe(expected);
  });

  it.each(['', '-1', '1e5', '12,5', '1,23', 'abc', '1.2.3', 'Infinity'])('refuses %j', (raw) => {
    expect(parseAmount(raw)).toBeUndefined();
  });
});

describe('compute', () => {
  it('plans the exercise example: 40% META / 60% AAPL in whole shares', () => {
    const result = compute(draft([row('META', '30', '512.40', '40'), row('AAPL', '20', '189.95', '60')]));
    expect(orders(result)).toEqual(['SELL 15 META', 'BUY 40 AAPL']);
    expect(result.kind === 'plan' && result.plan.cashAfter.amount.toString()).toBe('88');
  });

  it('plans in fractions when asked', () => {
    const result = compute(draft([row('META', '1', '100', '50'), row('AAPL', '0', '100', '50')], { lot: 'fractional' }));
    expect(orders(result)).toEqual(['SELL 0.5 META', 'BUY 0.5 AAPL']);
  });

  it('ignores blank rows and rows that are neither held nor targeted', () => {
    const result = compute(draft([row('META', '1', '100', '100'), row('', '', '', ''), row('KO', '', '', '')]));
    expect(result.kind).toBe('plan');
    expect(result.rowIssues.size).toBe(0);
  });

  it('is empty until a stock is held or targeted', () => {
    expect(compute(emptyDraft()).kind).toBe('empty');
  });

  it('flags each bad field, and never plans while any is bad', () => {
    const bad = row('ME TA', 'x', '', '120');
    const result = compute(draft([bad, row('AAPL', '1', '0', '50')], { cash: '-5', tolerance: '101', minTrade: 'a' }));
    expect(result.kind).toBe('invalid');
    expect(result.rowIssues.get(bad.id)).toEqual({
      ticker: expect.any(String),
      shares: expect.any(String),
      target: 'At most 100%',
      price: 'Price needed',
    });
    expect(Object.keys(result.formIssues).sort()).toEqual(['cash', 'minTrade', 'targets', 'tolerance']);
  });

  it('asks for a price only for a stock that is held or targeted', () => {
    const unpriced = row('KO', '0', '', '0');
    const result = compute(draft([row('META', '1', '100', '100'), unpriced]));
    expect(result.rowIssues.has(unpriced.id)).toBe(false);
  });

  it('refuses a ticker listed twice, whatever its case', () => {
    const second = row(' meta', '1', '100', '50');
    const result = compute(draft([row('META', '1', '100', '50'), second]));
    expect(result.rowIssues.get(second.id)?.ticker).toBe('META is listed twice');
  });

  it('requires targets that add up to exactly 100%', () => {
    const result = compute(draft([row('META', '1', '100', '33.33'), row('AAPL', '1', '100', '66.66')]));
    expect(result.formIssues.targets).toBe('Targets add up to 99.99%, not 100%');
  });

  it('shows weights and drift even while the plan is blocked', () => {
    const meta = row('META', '3', '100', '90');
    const result = compute(draft([meta, row('AAPL', '1', '', '0')], { cash: '100' }));
    expect(result.kind).toBe('invalid');
    expect(result.figures.rows.get(meta.id)?.value?.toString()).toBe('300');
    expect(result.figures.total).toBeUndefined(); // AAPL is held but unpriced
  });

  it('sells a stock in full when its target is 0%', () => {
    const result = compute(draft([row('META', '1', '100', '100'), row('TSLA', '2.5', '10', '0')], { cash: '0' }));
    expect(orders(result)).toContain('SELL 2.5 TSLA');
  });

  it('respects the drift tolerance and the minimum trade value', () => {
    const rows = [row('META', '11', '10', '50'), row('AAPL', '9', '10', '50')];
    // 55% / 45%: five points off target, and the fix is one $10 share each way.
    const strict = compute(draft(rows, { tolerance: '2' }));
    expect(strict.kind === 'plan' && strict.plan.status).toBe('REBALANCE');
    const within = compute(draft(rows, { tolerance: '5' }));
    expect(within.kind === 'plan' && within.plan.status).toBe('WITHIN_TOLERANCE');
    const tiny = compute(draft(rows, { minTrade: '50' }));
    expect(tiny.kind === 'plan' && tiny.plan.status).toBe('BELOW_MINIMUM_TRADE');
  });

  it('applies a plan to the form and then has nothing left to do', () => {
    const before = draft([row('META', '30', '512.40', '40'), row('AAPL', '20', '189.95', '60')]);
    const first = compute(before);
    if (first.kind !== 'plan') throw new Error('expected a plan');
    const after = applyPlan(before, first);
    expect(after.rows.map((r) => r.shares)).toEqual(['15', '60']);
    expect(after.cash).toBe('88.00');
    const second = compute(after);
    expect(second.kind === 'plan' && second.plan.status).toBe('BALANCED');
  });

  it('writes results that the form and storage read back exactly', () => {
    // Full-float prices with fractional lots leave cash longer than a typed field.
    const prices = ['189.9499969482422', '512.4000244140625', '415.1999816894531', '128.1000061035156', '242.75'];
    const before = { ...sampleDraft(), lot: 'fractional' as const };
    const d = { ...before, rows: before.rows.map((r, i) => ({ ...r, price: prices[i]! })) };
    const c = compute(d);
    if (c.kind !== 'plan') throw new Error('expected a plan');
    const placed = applyPlan(d, c);
    expect(placed.cash.length).toBeGreaterThan(20);
    expect(parsePortfolio(serialize(placed))).toEqual(placed);
    expect(compute(placed).kind).toBe('plan');
  });

  it('writes huge results in plain notation, never as an exponent', () => {
    const d = draft([row('AAA', '0', '0.00000000001', '100')], { cash: '99999999999999999999' });
    const c = compute(d);
    if (c.kind !== 'plan') throw new Error('expected a plan');
    expect(applyPlan(d, c).rows[0]?.shares).toBe('9999999999999999999900000000000');
  });

  it('refuses a result too long to keep rather than saving it', () => {
    // Out of reach of 20-character inputs; built by hand to test the guard.
    const d = draft([row('AAA', '0', `0.${'0'.repeat(50)}1`, '100')], { cash: '99999999999999999999' });
    const c = compute(d);
    if (c.kind !== 'plan') throw new Error('expected a plan');
    expect(() => applyPlan(d, c)).toThrow(ResultTooPreciseError);
  });

  it('plans the sample portfolio', () => {
    expect(compute(sampleDraft()).kind).toBe('plan');
  });
});

describe('storage', () => {
  it('round-trips a portfolio', () => {
    const original = sampleDraft();
    expect(parsePortfolio(serialize(original))).toEqual(original);
  });

  it.each([
    ['not JSON', '{'],
    ['another version', JSON.stringify({ version: 2, draft: emptyDraft() })],
    ['a wrong field type', JSON.stringify({ version: 1, draft: { ...emptyDraft(), cash: 5 } })],
    ['an unknown lot', JSON.stringify({ version: 1, draft: { ...emptyDraft(), lot: 'board' } })],
    ['a bad row', JSON.stringify({ version: 1, draft: { ...emptyDraft(), rows: [{ id: 'a' }] } })],
    ['an overlong field', JSON.stringify({ version: 1, draft: { ...emptyDraft(), cash: '9'.repeat(200) } })],
  ])('refuses %s', (_, text) => {
    expect(parsePortfolio(text)).toBeUndefined();
  });

  it('keeps an unreadable portfolio aside before the sample replaces it', () => {
    const items = new Map<string, string>([['trim.portfolio', '{"version":2}']]);
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    } as Storage;
    expect(load(storage).kind).toBe('unreadable');
    expect(items.get('trim.portfolio.unreadable')).toBe('{"version":2}');
    items.set('trim.portfolio', '{');
    load(storage);
    expect(items.get('trim.portfolio.unreadable')).toBe('{"version":2}');
  });

  it('still caps typed-only fields at 20 characters', () => {
    const long = '1'.repeat(21);
    expect(parsePortfolio(serialize(draft([row('META', '1', '1', long)])))).toBeUndefined();
    expect(parsePortfolio(serialize(draft([row('META', long, '1', '100')])))).toBeDefined();
  });

  it('gives repeated row ids new ones', () => {
    const rows = [row('A', '1', '1', '50'), row('B', '1', '1', '50')].map((r) => ({ ...r, id: 'same' }));
    const parsed = parsePortfolio(serialize(draft(rows)));
    expect(new Set(parsed?.rows.map((r) => r.id)).size).toBe(2);
  });
});

describe('reducer', () => {
  const start = (): AppState => ({ draft: draft([row('META', '1', '100', '100')]), undo: null });

  it('makes a typed price manual', () => {
    const state = { ...start() };
    const live = { ...state.draft.rows[0]!, priceSource: 'live' as const, priceAt: 1 };
    const next = reducer({ ...state, draft: { ...state.draft, rows: [live] } }, { type: 'edit-row', id: live.id, field: 'price', value: '101' });
    expect(next.draft.rows[0]).toMatchObject({ price: '101', priceSource: 'manual', priceAt: null });
  });

  it('applies a fetched price unless the user changed the price meanwhile', () => {
    const state = start();
    const id = state.draft.rows[0]!.id;
    const quotes = new Map([['META', { ok: true as const, price: '120', at: 5 }]]);
    const applied = reducer(state, { type: 'prices', quotes, priceAtRequest: new Map([[id, '100']]) });
    expect(applied.draft.rows[0]).toMatchObject({ price: '120', priceSource: 'live', priceAt: 5 });
    const kept = reducer(state, { type: 'prices', quotes, priceAtRequest: new Map([[id, '99']]) });
    expect(kept.draft.rows[0]?.price).toBe('100');
  });

  it('undoes a removal, and never leaves the table without a row', () => {
    const state = start();
    const removed = reducer(state, { type: 'remove-row', id: state.draft.rows[0]!.id });
    expect(removed.draft.rows).toHaveLength(1);
    expect(removed.draft.rows[0]?.ticker).toBe('');
    expect(removed.undo?.label).toBe('Removed META');
    expect(reducer(removed, { type: 'undo' }).draft).toBe(state.draft);
  });

  it('drops a pending undo on the next edit, so undo never discards it', () => {
    const state = start();
    const removed = reducer(state, { type: 'remove-row', id: state.draft.rows[0]!.id });
    const refreshed = reducer(removed, { type: 'prices', quotes: new Map(), priceAtRequest: new Map() });
    expect(refreshed.undo?.label).toBe('Removed META');
    const edited = reducer(refreshed, { type: 'edit', field: 'cash', value: '9999' });
    expect(edited.undo).toBeNull();
    expect(reducer(edited, { type: 'undo' }).draft.cash).toBe('9999');
  });
});

describe('format', () => {
  it('shows order quantities exactly', () => {
    const result = compute(draft([row('AAA', '1', '10', '100'), row('BBB', '0.0000001', '50', '0')]));
    if (result.kind !== 'plan') throw new Error('expected a plan');
    expect(result.plan.trades.map((trade) => format.quantity(trade.quantity))).toEqual(['0.0000001']);
    expect(format.quantity(new Decimal('4450549.454603'))).toBe('4,450,549.454603');
  });

  it('rounds weights and drift the same way', () => {
    const d = draft([row('AAA', '12345', '1', '10'), row('BBB', '0', '1', '90')], { cash: '87655' });
    const figures = compute(d).figures.rows.get(d.rows[0]!.id)!;
    expect(format.percent(figures.weight!)).toBe('12.34%');
    expect(format.drift(figures.drift!)).toBe('+2.34');
  });
});
