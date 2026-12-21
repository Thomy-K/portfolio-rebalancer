import { Download, Ellipsis, FileX, RefreshCw, RotateCcw, Upload } from 'lucide-react';
import { useRef } from 'react';
import * as format from '../model/format.js';
import type { Prices } from '../usePrices.js';

export function TopBar({
  prices,
  now,
  hasLivePrices,
  onLoadSample,
  onStartEmpty,
  onExport,
  onImport,
}: {
  prices: Prices;
  now: number;
  hasLivePrices: boolean;
  onLoadSample: () => void;
  onStartEmpty: () => void;
  onExport: () => void;
  onImport: (file: File) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const failed = [...prices.status.values()].filter((status) => status.state === 'error').length;
  const close = () => menu.current?.hidePopover();
  const stateText = prices.refreshing
    ? 'Fetching prices…'
    : failed > 0
      ? `${failed} ${failed === 1 ? 'price' : 'prices'} not updated`
      : prices.lastRefresh !== null
        ? 'Updated'
        : hasLivePrices
          ? ''
          : 'Sample prices';
  const ageText = stateText === 'Updated' && prices.lastRefresh !== null ? ` ${format.age(prices.lastRefresh, now)}` : '';

  return (
    <header className="bar">
      <div className="bar__brand">
        <Mark />
        <span className="bar__name">Trim</span>
      </div>
      <div className="bar__tools">
        {/* Only the state is live; the age ticks every minute and would be re-announced. */}
        <span className="bar__status">
          <span role="status">{stateText}</span>
          {ageText}
        </span>
        <button
          type="button"
          className="button button--on-dark bar__refresh"
          aria-label="Refresh prices"
          onClick={() => prices.refresh()}
          disabled={prices.refreshing}
        >
          <RefreshCw size={16} aria-hidden="true" className={prices.refreshing ? 'spin' : undefined} />
          <span className="bar__refresh-label">Refresh prices</span>
        </button>
        <button type="button" className="icon-button icon-button--on-dark" popoverTarget="portfolio-menu" aria-label="Portfolio menu">
          <Ellipsis size={18} aria-hidden="true" />
        </button>
        <div id="portfolio-menu" ref={menu} popover="auto" className="menu">
          <button type="button" onClick={() => { close(); onLoadSample(); }}>
            <RotateCcw size={16} aria-hidden="true" />
            Load sample portfolio
          </button>
          <button type="button" onClick={() => { close(); onStartEmpty(); }}>
            <FileX size={16} aria-hidden="true" />
            Start empty
          </button>
          <hr />
          <button type="button" onClick={() => { close(); onExport(); }}>
            <Download size={16} aria-hidden="true" />
            Export file
          </button>
          <button type="button" onClick={() => { close(); fileInput.current?.click(); }}>
            <Upload size={16} aria-hidden="true" />
            Import file
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file !== undefined) onImport(file);
          }}
        />
      </div>
    </header>
  );
}

/** A level waterline across a hull section: the app's whole idea in 24px. */
function Mark() {
  return (
    <svg className="bar__mark" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12h18" stroke="#E5488F" strokeWidth="2" strokeLinecap="round" />
      <path d="M5 12c0 4.4 3.1 7 7 7s7-2.6 7-7" fill="rgba(160, 205, 228, 0.35)" stroke="#CFE3EE" strokeWidth="1.5" />
      <path d="M12 12V4.5M12 4.5l4.5 5.5H12" fill="none" stroke="#CFE3EE" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
