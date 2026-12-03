import Link from "next/link";
import type { ForecastRecordRow } from "@/lib/forecast-record";

/**
 * Last round's strategy call, shown in full to a visitor without the pass.
 *
 * The live plan sheet is what the pass sells, so this is deliberately the
 * *completed* round: the call that was priced before it ran, what the pit log
 * says actually happened, and whether the shape matched. Nothing here is the
 * current weekend's forecast, and the row carries its saved/replay tag so a
 * rerun is never passed off as a pre-race call.
 */
function day(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
}

function stopsLabel(count: number): string {
  return count === 1 ? "1 stop" : `${count} stops`;
}

export default function StrategyLastRound({ row }: { row: ForecastRecordRow | null }) {
  if (!row) return null;

  return (
    <section className="panel demo-panel">
      <div className="panel-head">
        <h3>The last round, called in full</h3>
        <span className="mono">
          R{row.round} · {row.raceName} · {day(row.date)}
        </span>
      </div>
      <div className="record-table">
        <div className="record-row record-row-head mono">
          <span>Round</span>
          <span>Forecast favourite</span>
          <span>What happened</span>
          <span>Verdict</span>
        </div>
        <div className="record-row">
          <div className="record-race">
            <span className="mono record-round">R{row.round}</span>
            <strong>{row.raceName}</strong>
            <span className="mono record-dim">{day(row.date)}</span>
          </div>
          <div className="record-cell">
            <span>{row.predicted.label}</span>
            <span className="mono record-dim">
              {row.predicted.stops === 0
                ? "no stop"
                : `pit L${row.predicted.pitLaps.join(" / ")}`}{" "}
              · {Math.round(row.predicted.probability * 100)}%
            </span>
          </div>
          <div className="record-cell">
            <span>
              {row.winner} won on {stopsLabel(row.actual.winnerStops)}
            </span>
            <span className="mono record-dim">
              top ten median{" "}
              {row.actual.fieldStops === null ? "—" : stopsLabel(row.actual.fieldStops)}
              {row.actual.firstPitLap === null ? "" : ` · first stop L${row.actual.firstPitLap}`}
            </span>
          </div>
          <div className="record-cell">
            <span className={`mono record-verdict${row.stopsHit ? " is-hit" : " is-miss"}`}>
              {row.stopsHit ? "stop call matched" : "different shape"}
            </span>
            <span className="mono record-dim">
              {row.pitDelta === null
                ? "no pit window"
                : `window ${row.pitDelta > 0 ? "+" : ""}${row.pitDelta} laps`}
            </span>
            <span className={`mono record-src${row.predicted.source === "saved" ? " is-saved" : ""}`}>
              {row.predicted.source === "saved" ? "saved pre-race" : "replay"}
            </span>
          </div>
        </div>
      </div>
      <p className="record-legend">
        This is a completed round being scored, not this weekend&apos;s call. The plan sheet for
        the next race is on the pass —{" "}
        <Link className="text-link" href="/pricing">
          see what it includes ↗
        </Link>
      </p>
    </section>
  );
}
