import { Decimal } from '../../../src/index.js';
import type { Computation } from '../model/compute.js';
import type { HoldingRow } from '../model/draft.js';
import { drift as formatDrift, points } from '../model/format.js';
import { normalize } from '../usePrices.js';
import { swatch } from './swatch.js';

/**
 * Drift from target, drawn as a waterline: the target is the line, a stock
 * that is too heavy rides above it (sell), one that is too light sits below
 * it (buy), and a magenta mark shows where the plan leaves it.
 * Bar length is exactly proportional to the drift, on one scale for all columns.
 */
interface Column {
  readonly key: string;
  readonly label: string;
  readonly color: string | undefined;
  readonly now: Decimal;
  readonly after: Decimal | undefined;
}

const MIN_SCALE = new Decimal(0.05); // ±5 points, so a leftover of a fraction of a point stays small

export function Waterline({
  rows,
  computation,
  highlighted,
  onHighlight,
}: {
  rows: readonly HoldingRow[];
  computation: Computation;
  highlighted: string | null;
  onHighlight: (key: string | null) => void;
}) {
  const columns = buildColumns(rows, computation);
  if (columns.length === 0) return null;

  const scale = columns
    .flatMap((column) => [column.now.abs(), column.after?.abs() ?? new Decimal(0)])
    .reduce((max, value) => Decimal.max(max, value), MIN_SCALE);
  const height = (value: Decimal) => `${value.abs().dividedBy(scale).times(100).toDecimalPlaces(3).toString()}%`;
  const stale = computation.kind !== 'plan';
  const showAfter = computation.kind === 'plan' && computation.plan.requiresTrading;

  return (
    <section className="waterline" aria-labelledby="waterline-title" data-stale={stale || undefined}>
      <header className="waterline__head">
        <h2 id="waterline-title">Drift from target</h2>
        <ul className="legend" aria-hidden="true">
          <li><i className="key key--over" />Over</li>
          <li><i className="key key--under" />Under</li>
          {showAfter && <li><i className="key key--after" />After orders</li>}
        </ul>
      </header>
      <div className="waterline__scroll">
        <ol
          className="waterline__chart"
          style={{ minWidth: `calc(${columns.length} * var(--col))` }}
          onMouseLeave={() => onHighlight(null)}
        >
          {columns.map((column) => {
            const over = column.now.isPositive() && !column.now.isZero();
            return (
              <li
                key={column.key}
                className="column"
                data-dim={highlighted !== null && highlighted !== column.key ? true : undefined}
                onMouseEnter={() => onHighlight(column.key)}
              >
                <span className="sr-only">{describe(column)}</span>
                <div className="column__sea" aria-hidden="true">
                  <div className="column__half column__half--above">
                    {over && <div className="drift-bar drift-bar--over" style={{ height: height(column.now) }} />}
                    {column.after !== undefined && column.after.isPositive() && !column.after.isZero() && (
                      <div className="after" style={{ bottom: height(column.after) }} />
                    )}
                  </div>
                  <div className="column__half column__half--below">
                    {column.now.isNegative() && <div className="drift-bar drift-bar--under" style={{ height: height(column.now) }} />}
                    {column.after !== undefined && (column.after.isNegative() || column.after.isZero()) && (
                      <div className="after" style={{ top: height(column.after) }} />
                    )}
                  </div>
                </div>
                <div className="column__label" aria-hidden="true">
                  <span className="column__ticker">
                    {column.color !== undefined && <i className="swatch" style={{ background: column.color }} />}
                    {column.label}
                  </span>
                  <span className="column__drift" data-sign={sign(column.now)}>
                    {formatDrift(column.now)}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function buildColumns(rows: readonly HoldingRow[], computation: Computation): Column[] {
  const { figures } = computation;
  const after = new Map<string, Decimal>();
  let cashAfter: Decimal | undefined;
  if (computation.kind === 'plan' && computation.plan.requiresTrading) {
    for (const line of computation.plan.allocations) {
      const rowId = computation.rowIdByTicker.get(line.ticker);
      if (rowId !== undefined) after.set(rowId, line.projectedWeight.minus(line.targetWeight.fraction));
    }
    cashAfter = computation.plan.projectedCashWeight;
  }

  const columns: Column[] = [];
  rows.forEach((row, index) => {
    const ticker = normalize(row.ticker);
    const rowFigures = figures.rows.get(row.id);
    if (ticker === undefined || rowFigures?.drift === undefined) return;
    if (rowFigures.weight?.isZero() && rowFigures.target?.isZero()) return;
    columns.push({ key: row.id, label: ticker, color: swatch(index), now: rowFigures.drift, after: after.get(row.id) });
  });
  if (figures.cashWeight !== undefined && columns.length > 0) {
    columns.push({ key: 'cash', label: 'Cash', color: undefined, now: figures.cashWeight, after: cashAfter });
  }
  return columns;
}

function sign(value: Decimal): 'over' | 'under' | 'zero' {
  const points = value.times(100).toDecimalPlaces(2);
  if (points.isZero()) return 'zero';
  return points.isNegative() ? 'under' : 'over';
}

function describe({ label, now, after }: Column): string {
  const where = (value: Decimal) => {
    const s = sign(value);
    if (s === 'zero') return 'on target';
    return `${points(value.abs())} points ${s === 'over' ? 'over' : 'under'} target`;
  };
  return `${label}: ${where(now)}${after === undefined ? '' : `, ${where(after)} after orders`}.`;
}
