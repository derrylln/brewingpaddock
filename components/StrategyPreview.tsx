/**
 * The shape of the plan sheet with the numbers taken out. Like the predictor's
 * preview, it exists so a locked page can show what the pass buys without
 * pricing a single plan: nothing here comes from the forecast.
 */
const COMPOUND = { soft: "Soft", medium: "Medium", hard: "Hard" };
type Compound = keyof typeof COMPOUND;

const PLANS: Array<{ rank: number; width: number; compounds: Compound[] }> = [
  { rank: 1, width: 43, compounds: ["medium", "soft"] },
  { rank: 2, width: 27, compounds: ["soft", "soft"] },
  { rank: 3, width: 19, compounds: ["medium", "hard"] },
  { rank: 4, width: 11, compounds: ["hard", "soft"] },
];

export default function StrategyPreview() {
  return (
    <section className="forecast">
      <div className="forecast-head">
        <div>
          <p className="mono kicker-red">Round — · — ——— ————</p>
          <h2 className="forecast-title">Next Grand Prix</h2>
          <p className="mono forecast-sub">circuit — · — laps · country —</p>
        </div>
        <div className="forecast-method">
          <span className="mono">Most likely plan</span>
          <strong>—————————— ——— —— ————</strong>
          <span className="mono forecast-scenarios">— scenarios priced</span>
        </div>
      </div>

      <div className="forecast-plans">
        {PLANS.map((plan) => (
          <article key={plan.rank} className={`plan-card${plan.rank === 1 ? " is-favourite" : ""}`}>
            <div className="plan-top">
              <span className="mono plan-rank">{String(plan.rank).padStart(2, "0")}</span>
              <h3 className="plan-label">———— — ——</h3>
              <span className="mono plan-prob">{plan.width}%</span>
            </div>
            <div className="prob-bar" aria-hidden="true">
              <span style={{ width: `${plan.width}%` }} />
            </div>
            <div className="plan-stints" aria-hidden="true">
              {plan.compounds.map((compound, index) => (
                <span key={`${compound}-${index}`} className={`plan-stint cmp-${compound}`}>
                  <span className="mono">{compound[0].toUpperCase()}</span>
                  {COMPOUND[compound]}
                </span>
              ))}
            </div>
            <div className="plan-meta mono">
              <span>Pit L—</span>
              <span className="risk-dot risk-medium">medium risk</span>
              <span>+—s</span>
            </div>
            <p className="plan-note">——————————————</p>
          </article>
        ))}
      </div>

      <div className="forecast-body">
        <div className="panel ai-panel">
          <div className="panel-head">
            <h3>The desk&apos;s read</h3>
            <span className="mono ai-tag">model only</span>
          </div>
          <div className="sk-line w80" />
          <div className="sk-line w60" />
        </div>
        <div className="panel forecast-assumptions">
          <div className="panel-head">
            <h3>What is priced in</h3>
            <span className="mono">no black box</span>
          </div>
          <ul>
            <li>——————————————</li>
            <li>——————————————</li>
            <li>——————————————</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
