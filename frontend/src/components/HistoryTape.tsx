import type { HistoryEntry } from '../calculator/state.ts';

export interface HistoryTapeProps {
  entries: readonly HistoryEntry[];
  onRecall: (value: number) => void;
  onClear: () => void;
}

export function HistoryTape({ entries, onRecall, onClear }: HistoryTapeProps) {
  return (
    <aside className="history-panel" aria-labelledby="history-heading">
      <div className="history-header">
        <h2 id="history-heading" className="history-title">
          History
        </h2>
        <button
          type="button"
          className="btn-clear-history"
          onClick={onClear}
          disabled={entries.length === 0}
        >
          Clear
        </button>
      </div>

      {entries.length === 0 ? (
        <p className="history-empty">
          Calculations appear here. Select any entry to reuse its result.
        </p>
      ) : (
        <ul className="history-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="history-item-btn"
                onClick={() => onRecall(entry.result)}
              >
                <span className="visually-hidden">Recall </span>
                <span className="history-expr">{entry.expression} </span>
                <span className="history-res">= {entry.formattedResult}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
