import type { StopDistribution } from "@/lib/stop-counts";

/**
 * The race shape as odds: P(1 stop), P(2 stops), P(3 stops).
 *
 * This is the model's own plan probabilities, flattened by the temperature
 * fitted on 2024–25 so the number shown is closer to a real chance than to the
 * model's raw confidence. It is a summary, not the plan sheet: the plans, their
 * pit laps and the desk's read stay on the pass.
 */
export default function StopCountOdds({
  distribution,
  raceLabel,
}: {
  distribution: StopDistribution;
  raceLabel: string;
}) {
  const outcomes = [1, 2, 3];
  const peak = Math.max(...outcomes.map((stops) => distribution[stops] ?? 0), 0.01);

  return (
    <section className="panel odds-panel" aria-label="Stop-count odds">
      <div className="panel-head">
        <h3>Race shape, as odds</h3>
        <span className="mono">{raceLabel}</span>
      </div>
      <div className="odds-grid">
        {outcomes.map((stops) => {
          const share = distribution[stops] ?? 0;
          return (
            <div className="odds-item" key={stops}>
              <span className="mono odds-label">
                {stops} stop{stops === 1 ? "" : "s"}
              </span>
              <strong className="odds-value">{Math.round(share * 100)}%</strong>
              <div className="odds-bar" aria-hidden="true">
                <span style={{ width: `${Math.round((share / peak) * 100)}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <p className="record-note">
        The model&apos;s plan probabilities, calibrated on 43 completed rounds of 2024–25 and
        blended with how the last two runnings at this circuit went. This is how likely each race
        shape is, not a promise: a 40% shape is wrong more often than right.
      </p>
    </section>
  );
}
