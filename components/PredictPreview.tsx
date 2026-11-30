/**
 * The shape of the predictor, with the numbers taken out. It exists so the
 * locked page shows what the pass buys without mounting the real forecast: the
 * live panel runs 4,000 simulations and asks the model for a written read, and a
 * blurred copy of that is a bill, not a preview.
 */
const ROWS = [74, 61, 52, 44, 37, 31, 26, 22, 18, 15];

export default function PredictPreview() {
  return (
    <div className="predict">
      <div className="predict-head">
        <div>
          <p className="mono kicker-red">Forecast</p>
          <h2 className="predict-title">Next Grand Prix</h2>
          <p className="mono predict-sub">Round — · circuit — · race day —</p>
          <p className="mono predict-sub">Qualifying: —</p>
        </div>
        <div className="predict-meta">
          <div>
            <span className="mono label">Simulations</span>
            <strong className="mono">4,000</strong>
          </div>
          <div>
            <span className="mono label">Result rows</span>
            <strong className="mono">—</strong>
          </div>
          <div>
            <span className="mono label">Drivers</span>
            <strong className="mono">—</strong>
          </div>
        </div>
      </div>

      <div className="podium-cards">
        {["P1", "P2", "P3"].map((position) => (
          <div className="podium-card" key={position}>
            <div className="podium-pos mono">{position}</div>
            <h3 className="podium-name">————</h3>
            <p className="podium-team">————</p>
            <div className="podium-prob mono">—%</div>
            <div className="podium-sub mono">podium — · points —</div>
          </div>
        ))}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3>Win probability</h3>
          <span className="mono">top ten · seeded Monte Carlo</span>
        </div>
        <div className="prob-list">
          {ROWS.map((width, index) => (
            <div className="prob-row" key={index}>
              <span className="mono prob-rank">{String(index + 1).padStart(2, "0")}</span>
              <div className="prob-driver">
                <span className="prob-code mono" style={{ color: "var(--faint)" }}>
                  ---
                </span>
                <span className="prob-name">————————</span>
              </div>
              <div className="prob-bar">
                <span style={{ width: `${width}%`, background: "var(--line-2)" }} />
              </div>
              <span className="mono prob-value">—%</span>
              <span className="mono prob-extra">P3 —%</span>
              <span className="mono prob-extra">P10 —%</span>
            </div>
          ))}
        </div>
      </div>

      <div className="predict-split">
        {[0, 1].map((panel) => (
          <div className="panel" key={panel}>
            <div className="panel-head">
              <h3>{panel === 0 ? "Why the model likes them" : "Sanity check"}</h3>
              <span className="mono">{panel === 0 ? "factor weights" : "walk-forward backtest"}</span>
            </div>
            <div className="sk-line w80" />
            <div className="sk-line w60" />
            <div className="sk-line w70" />
          </div>
        ))}
      </div>
    </div>
  );
}
