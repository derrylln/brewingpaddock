/**
 * Blank rows in the shape of the track record, for the locked view. The real
 * rows are what the pass is selling, so they never reach a locked page.
 */
const DEFAULTS = ["Race", "Forecast favourite", "What happened", "Verdict"];

export default function RecordPreview({
  columns = DEFAULTS,
  rows = 5,
}: {
  columns?: string[];
  rows?: number;
}) {
  return (
    <div className="record-table">
      <div className="record-row record-row-head mono">
        {columns.map((column) => (
          <span key={column}>{column}</span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div className="record-row" key={index}>
          <div className="record-race">
            <span className="mono record-round">R—</span>
            <strong>————</strong>
            <span className="mono record-dim">—— ———</span>
          </div>
          <div className="record-cell">
            <span>——————————</span>
            <span className="mono record-dim">pit L— · —%</span>
          </div>
          <div className="record-cell">
            <span>———— on — stops</span>
            <span className="mono record-dim">median — stops</span>
          </div>
          <div className="record-cell">
            <span className="mono record-verdict is-miss">—— ——</span>
            <span className="mono record-dim">window — laps</span>
          </div>
        </div>
      ))}
    </div>
  );
}
