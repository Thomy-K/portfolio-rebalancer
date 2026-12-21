import { LoaderCircle, Plus, TriangleAlert, X } from 'lucide-react';
import { type Dispatch, useId } from 'react';
import type { Decimal } from '../../../src/index.js';
import type { Computation, RowIssues } from '../model/compute.js';
import { MAX_INPUT_LENGTH, MAX_ROWS, type HoldingRow, type PortfolioDraft } from '../model/draft.js';
import * as format from '../model/format.js';
import type { Action, RowField } from '../model/store.js';
import { type Prices, normalize } from '../usePrices.js';
import { swatch } from './swatch.js';

export function HoldingsTable({
  draft,
  computation,
  prices,
  now,
  dispatch,
  highlighted,
  onHighlight,
}: {
  draft: PortfolioDraft;
  computation: Computation;
  prices: Prices;
  now: number;
  dispatch: Dispatch<Action>;
  highlighted: string | null;
  onHighlight: (key: string | null) => void;
}) {
  const { figures, rowIssues, formIssues } = computation;
  const edit = (id: string, field: RowField) => (value: string) => dispatch({ type: 'edit-row', id, field, value });

  return (
    <section className="holdings" aria-labelledby="holdings-title">
      <h2 id="holdings-title" className="sr-only">Holdings</h2>
      <div className="table-scroll">
        <table className="grid" onMouseLeave={() => onHighlight(null)}>
          <colgroup>
            <col className="c-ticker" />
            <col className="c-shares" />
            <col className="c-price" />
            <col className="c-value" />
            <col className="c-weight" />
            <col className="c-target" />
            <col className="c-drift" />
            <col className="c-remove" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Symbol</th>
              <th scope="col" className="num">Shares</th>
              <th scope="col" className="num">Price</th>
              <th scope="col" className="num">Value</th>
              <th scope="col" className="num">Weight</th>
              <th scope="col" className="num">Target</th>
              <th scope="col" className="num">Drift</th>
              <th scope="col"><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {draft.rows.map((row, index) => {
              const rowFigures = figures.rows.get(row.id);
              const issues: RowIssues = rowIssues.get(row.id) ?? {};
              const ticker = normalize(row.ticker);
              const name = ticker ?? `row ${index + 1}`;
              return (
                <tr
                  key={row.id}
                  data-highlight={highlighted === row.id || undefined}
                  onMouseEnter={() => onHighlight(row.id)}
                >
                  <td>
                    <div className="ticker-cell">
                      <i className="swatch" style={{ background: swatch(index) }} aria-hidden="true" />
                      <Field
                        label={`Symbol, row ${index + 1}`}
                        value={row.ticker}
                        issue={issues.ticker}
                        onChange={edit(row.id, 'ticker')}
                        onBlur={() => {
                          if (ticker !== undefined && row.price.trim() === '') prices.refresh([ticker]);
                        }}
                        className="field--ticker"
                        placeholder="AAPL"
                        autoCapitalize="characters"
                      />
                    </div>
                  </td>
                  <td className="num">
                    <Field label={`Shares of ${name}`} value={row.shares} issue={issues.shares} onChange={edit(row.id, 'shares')} numeric placeholder="0" />
                  </td>
                  <td className="num">
                    <PriceCell
                      row={row}
                      ticker={ticker}
                      name={name}
                      issue={issues.price}
                      prices={prices}
                      now={now}
                      onChange={(value) => {
                        if (ticker !== undefined) prices.clear(ticker);
                        edit(row.id, 'price')(value);
                      }}
                    />
                  </td>
                  <td className="num figure">{rowFigures?.value === undefined ? '—' : format.money(rowFigures.value)}</td>
                  <td className="num figure">{rowFigures?.weight === undefined ? '—' : format.percent(rowFigures.weight)}</td>
                  <td className="num">
                    <Field label={`Target percent for ${name}`} value={row.target} issue={issues.target} onChange={edit(row.id, 'target')} numeric placeholder="0" suffix="%" />
                  </td>
                  <td className="num figure">
                    <Drift value={rowFigures?.drift} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="icon-button icon-button--quiet"
                      aria-label={`Remove ${name}`}
                      onClick={() => dispatch({ type: 'remove-row', id: row.id })}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr
              className="row-cash"
              data-highlight={highlighted === 'cash' || undefined}
              onMouseEnter={() => onHighlight('cash')}
            >
              <th scope="row">Cash</th>
              <td className="num" colSpan={3}>
                <Field label="Cash" value={draft.cash} issue={formIssues.cash} onChange={(value) => dispatch({ type: 'edit', field: 'cash', value })} numeric placeholder="0.00" wide />
              </td>
              <td className="num figure">{figures.cashWeight === undefined ? '—' : format.percent(figures.cashWeight)}</td>
              <td className="num figure muted">0.00%</td>
              <td className="num figure">
                <Drift value={figures.cashWeight} />
              </td>
              <td />
            </tr>
            <tr className="row-total">
              <th scope="row">Total</th>
              <td colSpan={2} />
              <td className="num figure strong">{figures.total === undefined ? '—' : format.money(figures.total)}</td>
              <td className="num figure">{figures.total === undefined ? '—' : '100.00%'}</td>
              <td className="num figure strong" data-invalid={formIssues.targets !== undefined || undefined}>
                {formIssues.targets !== undefined && <TriangleAlert size={14} aria-hidden="true" className="inline-icon" />}
                {format.percent(figures.targetTotal.dividedBy(100))}
              </td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="holdings__foot">
        <button
          type="button"
          className="button button--ghost"
          onClick={() => dispatch({ type: 'add-row' })}
          disabled={draft.rows.length >= MAX_ROWS}
        >
          <Plus size={16} aria-hidden="true" />
          Add stock
        </button>
        {formIssues.targets !== undefined && (
          <p className="issue" role="status">
            {formIssues.targets}
          </p>
        )}
      </div>
    </section>
  );
}

function PriceCell({
  row,
  ticker,
  name,
  issue,
  prices,
  now,
  onChange,
}: {
  row: HoldingRow;
  ticker: string | undefined;
  name: string;
  issue: string | undefined;
  prices: Prices;
  now: number;
  onChange: (value: string) => void;
}) {
  const sourceId = useId();
  const status = ticker === undefined ? undefined : prices.status.get(ticker);
  const source =
    status?.state === 'loading' ? (
      <span className="source source--loading" id={sourceId}>
        <LoaderCircle size={12} aria-hidden="true" className="spin" />
        Fetching
      </span>
    ) : status?.state === 'error' ? (
      <span className="source source--error" id={sourceId}>
        {status.message}
      </span>
    ) : row.priceSource === 'live' && row.priceAt !== null && row.price.trim() !== '' ? (
      <span className="source source--live" id={sourceId}>
        As of {format.asOf(row.priceAt, now)}
      </span>
    ) : null;

  return (
    <div className="price-cell">
      <Field
        label={`Price of ${name}`}
        value={row.price}
        issue={issue}
        onChange={onChange}
        numeric
        placeholder="0.00"
        describedBy={source === null ? undefined : sourceId}
      />
      {source}
    </div>
  );
}

function Drift({ value }: { value: Decimal | undefined }) {
  if (value === undefined) return <>—</>;
  const points = value.times(100).toDecimalPlaces(2);
  const sign = points.isZero() ? 'zero' : points.isNegative() ? 'under' : 'over';
  return <span data-sign={sign}>{format.drift(value)}</span>;
}

function Field({
  label,
  value,
  issue,
  onChange,
  onBlur,
  numeric = false,
  placeholder,
  prefix,
  suffix,
  className,
  autoCapitalize,
  wide = false,
  describedBy,
}: {
  label: string;
  value: string;
  issue: string | undefined;
  onChange: (value: string) => void;
  onBlur?: () => void;
  numeric?: boolean;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  className?: string;
  autoCapitalize?: string;
  wide?: boolean;
  describedBy?: string | undefined;
}) {
  const issueId = useId();
  const described = [issue === undefined ? undefined : issueId, describedBy].filter(Boolean).join(' ');
  return (
    <span className={['field', numeric ? 'field--num' : '', wide ? 'field--wide' : '', className ?? ''].join(' ').trim()} data-invalid={issue !== undefined || undefined}>
      {prefix !== undefined && <span className="field__affix" aria-hidden="true">{prefix}</span>}
      <input
        aria-label={label}
        aria-invalid={issue !== undefined || undefined}
        aria-describedby={described === '' ? undefined : described}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        inputMode={numeric ? 'decimal' : 'text'}
        autoComplete="off"
        spellCheck={false}
        maxLength={MAX_INPUT_LENGTH}
        placeholder={placeholder}
        autoCapitalize={autoCapitalize}
      />
      {suffix !== undefined && <span className="field__affix" aria-hidden="true">{suffix}</span>}
      {issue !== undefined && <span className="field__issue" id={issueId}>{issue}</span>}
    </span>
  );
}
