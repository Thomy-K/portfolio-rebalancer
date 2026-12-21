// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { emptyDraft, sampleDraft } from '../src/model/draft.js';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const orderRows = () => within(screen.getByRole('complementary')).getAllByRole('row').slice(1);

describe('App', () => {
  it('shows the sample plan on first run, then marks it as placed and undoes it', async () => {
    const user = userEvent.setup();
    render(<App initial={{ kind: 'first-run', draft: sampleDraft() }} />);

    expect(screen.getByText('5 orders')).toBeTruthy();
    expect(orderRows().map((row) => row.textContent)).toContain('Sell13META$512.40$6,661.20');

    await user.click(screen.getByRole('button', { name: 'Mark as placed' }));
    // Whole shares leave 0.35 points of drift: as close as possible, not on target.
    expect(screen.getByText('As close as possible')).toBeTruthy();
    expect(screen.queryByText('On target')).toBeNull();
    expect((screen.getByLabelText('Shares of META') as HTMLInputElement).value).toBe('17');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect((screen.getByLabelText('Shares of META') as HTMLInputElement).value).toBe('30');
    expect(screen.getByText('5 orders')).toBeTruthy();
  });

  it('names what blocks the plan and saves every edit', async () => {
    const user = userEvent.setup();
    render(<App initial={{ kind: 'first-run', draft: sampleDraft() }} />);

    const target = screen.getByLabelText('Target percent for AAPL');
    await user.clear(target);
    await user.type(target, '35');
    expect(screen.getByText('Targets add up to 105%, not 100%', { selector: 'li' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark as placed' })).toBeNull();
    expect(localStorage.getItem('trim.portfolio')).toContain('"target": "35"');
  });

  it('keeps working when prices cannot be fetched', async () => {
    const user = userEvent.setup();
    render(<App initial={{ kind: 'first-run', draft: sampleDraft() }} />);

    await user.click(screen.getByRole('button', { name: 'Refresh prices' }));
    expect(await screen.findByText('5 prices not updated')).toBeTruthy();
    expect(screen.getAllByText('Price service unreachable')).toHaveLength(5);
    expect(screen.getByText('5 orders')).toBeTruthy();
  });

  it('keeps the orders table inside its own scroll box', () => {
    render(<App initial={{ kind: 'first-run', draft: sampleDraft() }} />);
    expect(document.querySelector('table.orders')?.parentElement?.classList.contains('orders-scroll')).toBe(true);
  });

  it('says on target only when there is no drift left', () => {
    const [aapl] = sampleDraft().rows;
    render(<App initial={{ kind: 'saved', draft: { ...emptyDraft(), cash: '0', rows: [{ ...aapl!, shares: '10', price: '100', target: '100' }] } }} />);
    expect(screen.getByText('On target')).toBeTruthy();
  });

  it('marks the first-run portfolio as a sample until the user starts their own', async () => {
    const user = userEvent.setup();
    render(<App initial={{ kind: 'first-run', draft: sampleDraft() }} />);
    expect(screen.getByText('This is a sample portfolio.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Start empty' }));
    expect(screen.queryByText('This is a sample portfolio.')).toBeNull();
    expect((screen.getByLabelText('Symbol, row 1') as HTMLInputElement).value).toBe('');
  });

  it('keeps the sample notice in step with undo, both ways', async () => {
    const user = userEvent.setup();
    const [aapl] = sampleDraft().rows;
    const mine = { ...emptyDraft(), cash: '0', rows: [{ ...aapl!, ticker: 'MSFT', shares: '3', price: '400', target: '100' }] };
    render(<App initial={{ kind: 'saved', draft: mine }} />);
    expect(screen.queryByText('This is a sample portfolio.')).toBeNull();

    HTMLElement.prototype.hidePopover ??= () => {};
    await user.click(screen.getByRole('button', { name: 'Load sample portfolio', hidden: true }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect((screen.getByLabelText('Symbol, row 1') as HTMLInputElement).value).toBe('MSFT');
    expect(screen.queryByText('This is a sample portfolio.')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Load sample portfolio', hidden: true }));
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.getByText('This is a sample portfolio.')).toBeTruthy();
    await user.click(within(screen.getByText('This is a sample portfolio.').parentElement!).getByRole('button', { name: 'Start empty' }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('This is a sample portfolio.')).toBeTruthy();
  });

  it('labels an untouched sample on a later visit too', () => {
    render(<App initial={{ kind: 'saved', draft: sampleDraft() }} />);
    expect(screen.getByText('This is a sample portfolio.')).toBeTruthy();
  });

  it('clears a price error once the user types the price', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ chart: { result: null, error: { code: 'Not Found' } } }))));
    const user = userEvent.setup();
    render(<App initial={{ kind: 'saved', draft: emptyDraft() }} />);
    await user.type(screen.getByLabelText('Symbol, row 1'), 'ZZZQ');
    await user.tab();
    expect(await screen.findByText('No price found for this symbol')).toBeTruthy();
    await user.type(screen.getByLabelText('Price of ZZZQ'), '12.50');
    expect(screen.queryByText('No price found for this symbol')).toBeNull();
    expect(screen.queryByText('1 price not updated')).toBeNull();
  });

  it('announces price state changes, not the minutes ticking by', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      const chart = { chart: { result: [{ meta: { regularMarketPrice: 190, currency: 'USD', regularMarketTime: 1_700_000_000 } }], error: null } };
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(chart))));
      const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
      render(<App initial={{ kind: 'saved', draft: sampleDraft() }} />);
      await user.click(screen.getByRole('button', { name: 'Refresh prices' }));
      const live = document.querySelector('.bar__status [role="status"]')!;
      await vi.waitFor(() => expect(live.textContent).toBe('Updated'));
      for (let i = 0; i < 6; i++) act(() => void vi.advanceTimersByTime(30_000));
      expect(live.textContent).toBe('Updated');
      expect(live.parentElement?.textContent).toBe('Updated 3 min ago');
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns when a saved portfolio could not be read, without a second sample notice', async () => {
    const user = userEvent.setup();
    render(<App initial={{ kind: 'unreadable', draft: sampleDraft() }} />);
    expect(screen.getByText(/could not be read/)).toBeTruthy();
    expect(screen.queryByText('This is a sample portfolio.')).toBeNull();

    HTMLElement.prototype.hidePopover ??= () => {};
    await user.click(screen.getByRole('button', { name: 'Load sample portfolio', hidden: true }));
    await user.click(within(screen.getByText('Sample loaded').parentElement!).getByRole('button', { name: 'Dismiss' }));
    expect(screen.getByText('This is a sample portfolio.')).toBeTruthy();
  });
});
