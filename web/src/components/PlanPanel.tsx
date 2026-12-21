import { ArrowRight, Check, Copy } from 'lucide-react';
import { type Dispatch, useEffect, useId, useState } from 'react';
import type { RebalancePlan, RebalanceStatus } from '../../../src/index.js';
import type { Computation } from '../model/compute.js';
import { MAX_INPUT_LENGTH, type PortfolioDraft } from '../model/draft.js';
import * as format from '../model/format.js';
import type { Action } from '../model/store.js';

const STATUS_TEXT: Record<Exclude<RebalanceStatus, 'REBALANCE'>, string> = {
  BALANCED: 'On target',
  WITHIN_TOLERANCE: 'Within tolerance',
  BELOW_MINIMUM_TRADE: 'Every trade is under your minimum',
  EMPTY_PORTFOLIO: 'Nothing to invest yet',
};

export function PlanPanel({
  draft,
  computation,
  dispatch,
  onExecute,
}: {
  draft: PortfolioDraft;
  computation: Computation;
  dispatch: Dispatch<Action>;
  onExecute: () => void;
}) {
  return (
    <aside className="plan" aria-labelledby="plan-title">
      <div className="plan__card">
        <PlanBody computation={computation} rows={draft.rows} onExecute={onExecute} />
      </div>
      <Settings draft={draft} computation={computation} dispatch={dispatch} />
    </aside>
  );
}

function PlanBody({ computation, rows, onExecute }: { computation: Computation; rows: PortfolioDraft['rows']; onExecute: () => void }) {
  if (computation.kind === 'empty') {
    return (
      <>
        <h2 id="plan-title" className="plan__title">Orders</h2>
        <p className="plan__state">Add a stock with its shares, price and target.</p>
      </>
    );
  }
  if (computation.kind === 'invalid') {
    const issues = describeIssues(computation, rows);
    const shown = issues.slice(0, MAX_LISTED_ISSUES);
    return (
      <>
        <h2 id="plan-title" className="plan__title">Orders</h2>
        <div className="plan__state plan__state--issue" role="status">
          <p>To see orders, fix:</p>
          <ul>
            {shown.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
            {issues.length > shown.length && <li>{issues.length - shown.length} more</li>}
          </ul>
        </div>
      </>
    );
  }
  const { plan } = computation;
  return (
    <>
      <div className="plan__head">
        <h2 id="plan-title" className="plan__title">Orders</h2>
        <span className="plan__status" data-status={plan.status} role="status">
          {statusText(plan)}
        </span>
      </div>
      {plan.requiresTrading && <Orders plan={plan} />}
      <Summary plan={plan} />
      {plan.requiresTrading && <Actions plan={plan} onExecute={onExecute} />}
    </>
  );
}

function statusText(plan: RebalancePlan): string {
  if (plan.status === 'REBALANCE') return `${plan.trades.length} ${plan.trades.length === 1 ? 'order' : 'orders'}`;
  // The engine also says BALANCED when no affordable lot gets any closer.
  if (plan.status === 'BALANCED' && format.drift(plan.valuation.maxAbsoluteDrift()) !== '0.00') return 'As close as possible';
  return STATUS_TEXT[plan.status];
}

const MAX_LISTED_ISSUES = 4;
const FIELD_NAMES = { ticker: 'symbol', shares: 'shares', price: 'price', target: 'target' } as const;

/** Every problem in plain words, the plan-wide ones first. */
function describeIssues(computation: Computation, rows: PortfolioDraft['rows']): string[] {
  const { formIssues, rowIssues } = computation;
  const issues = [
    formIssues.general,
    formIssues.targets,
    formIssues.cash === undefined ? undefined : `Cash: ${formIssues.cash.toLowerCase()}`,
    formIssues.tolerance === undefined ? undefined : `Ignore drift under: ${formIssues.tolerance.toLowerCase()}`,
    formIssues.minTrade === undefined ? undefined : `Skip orders under: ${formIssues.minTrade.toLowerCase()}`,
  ].filter((issue): issue is string => issue !== undefined);
  rows.forEach((row, index) => {
    const found = rowIssues.get(row.id);
    if (found === undefined) return;
    const name = row.ticker.trim().toUpperCase() || `Row ${index + 1}`;
    for (const field of ['ticker', 'shares', 'price', 'target'] as const) {
      const message = found[field];
      if (message !== undefined) issues.push(`${name} ${FIELD_NAMES[field]}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`);
    }
  });
  return issues;
}

function Orders({ plan }: { plan: RebalancePlan }) {
  // Fractional quantities and large amounts have no fixed width: the table scrolls inside the card.
  return (
    <div className="orders-scroll">
      <table className="orders">
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Side</span></th>
            <th scope="col" className="num">Shares</th>
            <th scope="col">Symbol</th>
            <th scope="col" className="num">Price</th>
            <th scope="col" className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {plan.trades.map((trade) => (
            <tr key={trade.ticker}>
              <td>
                <span className="side" data-side={trade.side}>{trade.side === 'SELL' ? 'Sell' : 'Buy'}</span>
              </td>
              <td className="num figure">{format.quantity(trade.quantity)}</td>
              <td className="symbol">{trade.ticker}</td>
              <td className="num figure muted">{format.price(trade.price.amount)}</td>
              <td className="num figure">{format.money(trade.notional.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Summary({ plan }: { plan: RebalancePlan }) {
  const sold = plan.sells.reduce((sum, trade) => sum.plus(trade.notional.amount), plan.cashBefore.amount.times(0));
  const bought = plan.buys.reduce((sum, trade) => sum.plus(trade.notional.amount), plan.cashBefore.amount.times(0));
  return (
    <dl className="summary">
      {plan.requiresTrading && (
        <>
          <div>
            <dt>Sells raise</dt>
            <dd className="figure">{format.money(sold)}</dd>
          </div>
          <div>
            <dt>Buys cost</dt>
            <dd className="figure">{format.money(bought)}</dd>
          </div>
        </>
      )}
      <div>
        <dt>Cash {plan.requiresTrading ? 'after' : 'now'}</dt>
        <dd className="figure">{format.money(plan.cashAfter.amount)}</dd>
      </div>
      <div>
        <dt>Largest drift</dt>
        <dd className="figure">
          {plan.requiresTrading ? (
            <>
              {format.drift(plan.valuation.maxAbsoluteDrift())} <ArrowRight size={14} className="arrow" aria-hidden="true" />
              <span className="sr-only">becomes</span>{' '}
              <strong>{format.drift(plan.projectedMaxDrift)}</strong>
            </>
          ) : (
            format.drift(plan.valuation.maxAbsoluteDrift())
          )}{' '}
          pts
        </dd>
      </div>
    </dl>
  );
}

function Actions({ plan, onExecute }: { plan: RebalancePlan; onExecute: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const text = plan.trades
      .map((trade) => `${trade.side} ${trade.quantity.toString()} ${trade.ticker} @ ${trade.price.amount.toString()}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      window.prompt('Copy the orders', text);
    }
  };

  return (
    <div className="plan__actions">
      <button type="button" className="button button--secondary" onClick={() => void copy()}>
        {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy orders'}
      </button>
      <button type="button" className="button button--primary" onClick={onExecute}>
        Mark as placed
      </button>
    </div>
  );
}

function Settings({ draft, computation, dispatch }: { draft: PortfolioDraft; computation: Computation; dispatch: Dispatch<Action> }) {
  const { formIssues } = computation;
  return (
    <section className="settings" aria-labelledby="settings-title">
      <h2 id="settings-title" className="settings__title">Settings</h2>
      <fieldset className="segmented">
        <legend>Trade in</legend>
        <div className="segmented__track">
          {(['whole', 'fractional'] as const).map((lot) => (
            <label key={lot}>
              <input
                type="radio"
                name="lot"
                value={lot}
                checked={draft.lot === lot}
                onChange={() => dispatch({ type: 'set-lot', lot })}
              />
              <span>{lot === 'whole' ? 'Whole shares' : 'Fractions'}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <SettingField
        label="Ignore drift under"
        suffix="pts"
        value={draft.tolerance}
        issue={formIssues.tolerance}
        onChange={(value) => dispatch({ type: 'edit', field: 'tolerance', value })}
      />
      <SettingField
        label="Skip orders under"
        prefix="$"
        value={draft.minTrade}
        issue={formIssues.minTrade}
        onChange={(value) => dispatch({ type: 'edit', field: 'minTrade', value })}
      />
    </section>
  );
}

function SettingField({
  label,
  value,
  issue,
  onChange,
  prefix,
  suffix,
}: {
  label: string;
  value: string;
  issue: string | undefined;
  onChange: (value: string) => void;
  prefix?: string;
  suffix?: string;
}) {
  const inputId = useId();
  const issueId = useId();
  return (
    <div className="setting">
      <label className="setting__label" htmlFor={inputId}>
        {label}
      </label>
      <span className="field field--num field--boxed" data-invalid={issue !== undefined || undefined}>
        {prefix !== undefined && <span className="field__affix" aria-hidden="true">{prefix}</span>}
        <input
          id={inputId}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          inputMode="decimal"
          autoComplete="off"
          maxLength={MAX_INPUT_LENGTH}
          placeholder="0"
          aria-invalid={issue !== undefined || undefined}
          aria-describedby={issue === undefined ? undefined : issueId}
        />
        {suffix !== undefined && <span className="field__affix" aria-hidden="true">{suffix}</span>}
      </span>
      {issue !== undefined && (
        <span className="setting__issue" id={issueId}>
          {issue}
        </span>
      )}
    </div>
  );
}
