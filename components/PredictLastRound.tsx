import Link from "next/link";
import type { PredictRecordRow } from "@/lib/predict-record";

/**
 * Last round's ranking, shown in full to a visitor without the pass. The live
 * board for the next race stays behind the pass; this is the completed round,
 * with the model's top three against the actual podium and its saved/replay
 * tag, so a rerun is never presented as a pre-race call.
 */
function day(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
}

export default function PredictLastRound({ row }: { row: PredictRecordRow | null }) {
  if (!row) return null;

  return (
    <section className="panel demo-panel">
      <div className="panel-head">
        <h3>The last round, scored in full</h3>
        <span className="mono">
          R{row.round} · {row.raceName} · {day(row.date)}
        </span>
      </div>
      <div className="record-table">
        <div className="record-row record-row-head mono">
          <span>Round</span>
          <span>Model&apos;s top three</span>
          <span>Actual podium</span>
          <span>Verdict</span>
        </div>
        <div className="record-row">
          <div className="record-race">
            <span className="mono record-round">R{row.round}</span>
            <strong>{row.raceName}</strong>
            <span className="mono record-dim">{day(row.date)}</span>
          </div>
          <div className="record-cell">
            <span className="mono">{row.predicted.join(" · ")}</span>
          </div>
          <div className="record-cell">
            <span className="mono">{row.actual.join(" · ")}</span>
          </div>
          <div className="record-cell">
            <span className={`mono record-verdict${row.winnerCalled ? " is-hit" : " is-miss"}`}>
              {row.winnerCalled
                ? "winner called"
                : row.winnerInTop3
                  ? "winner in top three"
                  : "winner missed"}
            </span>
            <span className="mono record-dim">
              {row.podiumHits}/3 podium
              {row.predictedSize >= 10 ? ` · ${row.top10Hits}/10 points` : " · top three only"}
            </span>
            <span className={`mono record-src${row.source === "saved" ? " is-saved" : ""}`}>
              {row.source === "saved" ? "saved pre-race" : "replay"}
            </span>
          </div>
        </div>
      </div>
      <p className="record-legend">
        This is a completed round being scored, not this weekend&apos;s grid. The live board and
        its probabilities are on the pass —{" "}
        <Link className="text-link" href="/pricing">
          see what it includes ↗
        </Link>
      </p>
    </section>
  );
}
