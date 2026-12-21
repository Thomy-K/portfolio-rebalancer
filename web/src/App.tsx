import { Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useReducer, useState } from 'react';
import { HoldingsTable } from './components/HoldingsTable.js';
import { PlanPanel } from './components/PlanPanel.js';
import { TopBar } from './components/TopBar.js';
import { Waterline } from './components/Waterline.js';
import { ResultTooPreciseError, applyPlan, compute } from './model/compute.js';
import { emptyDraft, looksLikeSample, sampleDraft } from './model/draft.js';
import { type LoadResult, parsePortfolio, save, serialize } from './model/storage.js';
import { type AppState, reducer } from './model/store.js';
import { usePrices } from './usePrices.js';

/**
 * One screen: the holdings on the left, the orders on the right, and the
 * waterline above them. Every edit recomputes the plan from scratch (the
 * engine needs a few milliseconds even at the 100-row limit), so the screen
 * never shows a plan that disagrees with the table.
 */
export function App({ initial }: { initial: LoadResult }) {
  const [state, dispatch] = useReducer(reducer, initial, initialState);
  const [notice, setNotice] = useState<string | null>(
    initial.kind === 'unreadable' ? 'Your saved portfolio could not be read, so the sample is shown.' : null,
  );
  // After an unreadable save, the warning already says the sample is shown.
  const [sampleDismissed, setSampleDismissed] = useState(initial.kind === 'unreadable');
  const [saved, setSaved] = useState(true);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const now = useNow();
  const { draft } = state;
  const prices = usePrices(draft, dispatch);
  const computation = useMemo(() => compute(draft), [draft]);
  // Made-up holdings are labelled for as long as they are on screen, whatever brought them back.
  const sampleShown = !sampleDismissed && looksLikeSample(draft);

  useEffect(() => {
    setSaved(save(draft));
  }, [draft]);

  const execute = () => {
    if (computation.kind !== 'plan') return;
    try {
      dispatch({ type: 'replace', draft: applyPlan(draft, computation), label: 'Orders marked as placed' });
    } catch (error) {
      setNotice(
        error instanceof ResultTooPreciseError
          ? 'These orders leave amounts too precise to keep. Enter the new shares and cash by hand.'
          : 'The orders no longer match the table. Check them and try again.',
      );
    }
  };

  const startEmpty = () => {
    dispatch({ type: 'replace', draft: emptyDraft(), label: 'Portfolio cleared' });
  };

  const importFile = async (file: File) => {
    const parsed = file.size > 1_000_000 ? undefined : parsePortfolio(await file.text());
    if (parsed === undefined) {
      setNotice(`${file.name} is not a portfolio exported from Trim.`);
      return;
    }
    dispatch({ type: 'replace', draft: parsed, label: `Imported ${file.name}` });
  };

  return (
    <>
      <TopBar
        prices={prices}
        now={now}
        hasLivePrices={draft.rows.some((row) => row.priceSource === 'live')}
        onLoadSample={() => {
          dispatch({ type: 'replace', draft: sampleDraft(), label: 'Sample loaded' });
          setSampleDismissed(false);
        }}
        onStartEmpty={startEmpty}
        onExport={() => download(serialize(draft))}
        onImport={(file) => void importFile(file)}
      />
      <main className="layout">
        <div className="notices" aria-live="polite">
          {sampleShown && state.undo === null && (
            <div className="notice notice--info">
              <span>This is a sample portfolio.</span>
              <button type="button" className="button button--link" onClick={startEmpty}>
                Start empty
              </button>
              <button type="button" className="icon-button icon-button--quiet" aria-label="Dismiss" onClick={() => setSampleDismissed(true)}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          {state.undo !== null && (
            <div className="notice">
              <span>{state.undo.label}</span>
              <button type="button" className="button button--link" onClick={() => dispatch({ type: 'undo' })}>
                <Undo2 size={16} aria-hidden="true" />
                Undo
              </button>
              <button type="button" className="icon-button icon-button--quiet" aria-label="Dismiss" onClick={() => dispatch({ type: 'dismiss-undo' })}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          {notice !== null && (
            <div className="notice notice--warn">
              <span>{notice}</span>
              <button type="button" className="icon-button icon-button--quiet" aria-label="Dismiss" onClick={() => setNotice(null)}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          {!saved && <div className="notice notice--warn">This browser is not saving your portfolio. Export it to keep a copy.</div>}
        </div>
        <div className="work">
          <Waterline rows={draft.rows} computation={computation} highlighted={highlighted} onHighlight={setHighlighted} />
          <HoldingsTable
            draft={draft}
            computation={computation}
            prices={prices}
            now={now}
            dispatch={dispatch}
            highlighted={highlighted}
            onHighlight={setHighlighted}
          />
        </div>
        <PlanPanel draft={draft} computation={computation} dispatch={dispatch} onExecute={execute} />
      </main>
    </>
  );
}

function initialState(initial: LoadResult): AppState {
  return { draft: initial.draft, undo: null };
}

/** The current time, ticking every 30 s, for "Live · 3 min ago" labels. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function download(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `portfolio-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
