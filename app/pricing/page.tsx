import type { Metadata } from "next";
import Link from "next/link";
import PassCheckout from "@/components/PassCheckout";
import { getForecastRecord, type ForecastRecord } from "@/lib/forecast-record";
import { instagramHandle, instagramUrl } from "@/lib/instagram";
import { getPredictRecord, type PredictRecord } from "@/lib/predict-record";
import { checkoutOpen } from "@/lib/payments";
import { passPrice } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "The paddock pass",
  description:
    "The strategist's plan sheet and the predictor's board behind one small pass — with both models' pre-race calls and track records shown before you pay. The rest of Brewing Paddock stays free.",
};

/** The price and the record are read on the server, so no env value reaches a bundle. */
export const dynamic = "force-dynamic";

function day(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
}

function pct(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

function stopsLabel(count: number): string {
  return count === 1 ? "1 stop" : `${count} stops`;
}

/**
 * One completed round of the strategist, exactly as the record panel scores it.
 * The full season is what the pass sells; this is the sample that lets a visitor
 * check the model before paying for it.
 */
function StrategistProof({ record }: { record: ForecastRecord }) {
  if (record.scored === 0) {
    return (
      <p className="record-note">
        No completed round has a pit log yet. The first saved call is scored when its race
        finishes — the full record opens with the pass.
      </p>
    );
  }

  const row = record.rows[0] ?? null;

  return (
    <>
      <div className="record-stats">
        <div>
          <span className="mono label">Stop call matched</span>
          <strong className="mono">
            {record.stopsHits}/{record.scored}
          </strong>
          <span className="mono record-dim">
            always one stop {record.baselines.oneStopHits}/{record.scored}
          </span>
        </div>
        <div>
          <span className="mono label">Pit window error</span>
          <strong className="mono">
            {record.meanPitError === null ? "—" : `±${record.meanPitError.toFixed(1)} laps`}
          </strong>
          <span className="mono record-dim">
            {record.baselines.medianPitLap === null || record.baselines.medianPitError === null
              ? "no constant baseline"
              : `always pit L${record.baselines.medianPitLap} ±${record.baselines.medianPitError.toFixed(1)}`}
          </span>
        </div>
        <div>
          <span className="mono label">Calls saved pre-race</span>
          <strong className="mono">
            {record.saved}/{record.scored}
          </strong>
        </div>
      </div>

      {row ? (
        <div className="record-table">
          <div className="record-row record-row-head mono">
            <span>Race</span>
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
              <span
                className={`mono record-src${row.predicted.source === "saved" ? " is-saved" : ""}`}
              >
                {row.predicted.source === "saved" ? "saved pre-race" : "replay"}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <p className="record-note">
        The latest completed round, shown unchanged. The totals above score all {record.scored}{" "}
        rounds; the pass opens every row, with each call&apos;s window error.
      </p>
    </>
  );
}

/** One completed round of the predictor, scored against the classification. */
function PredictorProof({ record }: { record: PredictRecord }) {
  if (record.scored === 0) {
    return (
      <p className="record-note">
        No completed round has a classification yet. The first frozen ranking is scored when its
        race finishes — the full record opens with the pass.
      </p>
    );
  }

  const row = record.rows[0] ?? null;

  return (
    <>
      <div className="record-stats">
        <div>
          <span className="mono label">Winner in top three</span>
          <strong className="mono">
            {record.winnerTop3}/{record.scored}
          </strong>
        </div>
        <div>
          <span className="mono label">Podium hit rate</span>
          <strong className="mono">{pct(record.podiumRate)}</strong>
        </div>
        <div>
          <span className="mono label">Top ten hit rate</span>
          <strong className="mono">{pct(record.top10Rate)}</strong>
        </div>
      </div>

      {row ? (
        <div className="record-table">
          <div className="record-row record-row-head mono">
            <span>Race</span>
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
              <span
                className={`mono record-verdict${row.winnerCalled ? " is-hit" : " is-miss"}`}
              >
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
      ) : null}

      <p className="record-note">
        The latest completed round, shown unchanged. The pass opens every row, with the podium and
        top-ten hits on each.
      </p>
    </>
  );
}

export default async function PricingPage() {
  const price = passPrice();
  const open = checkoutOpen();
  // A marketing page must render even when a data source is having a bad day.
  const [forecast, predict] = await Promise.all([
    getForecastRecord().catch(() => null),
    getPredictRecord().catch(() => null),
  ]);

  return (
    <div className="page">
      <div className="shell">
        <header className="page-head">
          <p className="mono kicker-red">The paddock pass</p>
          <h1 className="page-title">
            The desk,
            <br />
            <em>unlocked.</em>
          </h1>
          <p className="page-deck">
            Two tools sit behind the pass: the strategist&apos;s full plan sheet and the
            predictor&apos;s board, with every round of both models&apos; records. The wire,
            telemetry, the FIA papers, every race debrief and all of the paddock&apos;s visual work
            stay free — the pass adds the edge, it does not take the desk away.
          </p>
        </header>

        <div className="pricing-hero">
          <div className="panel pricing-card">
            <p className="mono field-label">One pass · both tools</p>
            <p className="pass-price">
              <span>{price.usd}</span>
              <span className="mono pass-price-currency">USD</span>
              <span className="pass-price-or">or</span>
              <span>{price.idr}</span>
              <span className="mono pass-price-currency">IDR</span>
            </p>
            <p className="data-note mono">
              A month, cancel whenever. Quoted in dollars and rupiah — your card is charged in the
              one it uses.
            </p>
            <div className="unlock-row">
              {open ? (
                <PassCheckout label={`Get the pass · ${price.usd} a month`} />
              ) : (
                <span className="btn btn-primary paywall-soon">Passes open soon</span>
              )}
              <Link className="btn btn-ghost" href="/unlock">
                {open ? "Already have a pass? Sign in" : "Owner? Sign in"}
              </Link>
            </div>
            <p className="pricing-fine mono">
              {open
                ? "Card and receipt are handled by Stripe. Sign in first: the pass attaches to your account."
                : "No checkout is open yet — this page is the offer, not a payment."}
            </p>
          </div>

          <div className="panel pricing-list">
            <div className="panel-head">
              <h3>Inside the pass</h3>
              <span className="mono">the paid edge</span>
            </div>
            <ul>
              <li>
                <strong>The strategist&apos;s plan sheet</strong>
                <span>
                  Every priced plan for the weekend, the desk&apos;s written read and the
                  assumptions behind the call.
                </span>
              </li>
              <li>
                <strong>The predictor&apos;s board</strong>
                <span>
                  4,000 seeded races: podium and win probability, the factor breakdown and the
                  sanity check.
                </span>
              </li>
              <li>
                <strong>The full track records</strong>
                <span>
                  Every round of both models, frozen pre-race or replayed, scored against what
                  actually happened.
                </span>
              </li>
              <li>
                <strong>The call before the flag</strong>
                <span>
                  This weekend&apos;s sheet and board, locked in before the lights go out.
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div className="panel pricing-free">
          <p className="mono kicker-red">Still free</p>
          <p className="pricing-free-copy">
            The desk and the championship, the wire, telemetry, the FIA papers, every race debrief,
            and every photo, edit and story we publish. None of it moves behind the pass.
          </p>
          <div className="pricing-free-links">
            <Link href="/">The desk</Link>
            <Link href="/news">The wire</Link>
            <Link href="/telemetry">Telemetry</Link>
            <Link href="/papers">Papers</Link>
          </div>
        </div>

        <section className="record pricing-proof">
          <div className="record-head">
            <div>
              <p className="mono kicker-red">The receipts</p>
              <h2 className="record-title">Why pay for a model?</h2>
              <p className="mono record-sub">
                Both records are public because a model you cannot check is not worth paying for
              </p>
            </div>
          </div>

          <p className="record-legend">
            <strong>saved</strong> was written down before that race and cannot change;{" "}
            <strong>replay</strong> is today&apos;s model rerun on a past race. The strategist&apos;s
            totals are the whole season; one round of each is shown here and the pass opens every
            row.
          </p>

          <div className="pricing-model">
            <div className="pricing-model-head">
              <h3>Race strategist</h3>
              <span className="mono">
                plan vs pit log · {forecast ? `${forecast.season}` : "season"}
              </span>
            </div>
            {forecast ? (
              <StrategistProof record={forecast} />
            ) : (
              <p className="record-note">
                The record is unavailable right now. It is scored after every round, and the full
                tables are inside the pass.
              </p>
            )}
          </div>

          <div className="pricing-model">
            <div className="pricing-model-head">
              <h3>Race predictor</h3>
              <span className="mono">
                ranking vs classification · {predict ? `${predict.season}` : "season"}
              </span>
            </div>
            {predict ? (
              <PredictorProof record={predict} />
            ) : (
              <p className="record-note">
                The record is unavailable right now. It is scored after every round, and the full
                tables are inside the pass.
              </p>
            )}
          </div>
        </section>

        <section className="pricing-faq">
          <h2 className="pricing-faq-title">Before you ask</h2>
          <div className="pricing-faq-grid">
            <div>
              <h3>What stays free?</h3>
              <p>
                The whole editorial site: the desk and the championship, the wire, telemetry, the FIA
                papers, every race debrief and the photos and stories we publish. The pass only opens
                the two models.
              </p>
            </div>
            <div>
              <h3>Is it a subscription?</h3>
              <p>
                A monthly pass, cancel whenever. The charge is {price.usd} in USD, taken by Stripe on
                its own checkout page. The rupiah figure is shown for reference; the card is charged
                in dollars.
              </p>
            </div>
            <div>
              <h3>Why is the record public?</h3>
              <p>
                Because a model you cannot check is not worth paying for. Every round is scored
                against the official result, and each row says whether the call was frozen before the
                race or replayed with today&apos;s model.
              </p>
            </div>
            <div>
              <h3>What does my pass pay for?</h3>
              <p>
                The models and the data plumbing behind them — and the visual work that makes the
                paddock worth following. The pass is how the free side keeps being free.
              </p>
            </div>
          </div>
        </section>

        <div className="panel pricing-support">
          <p className="mono kicker-red">Why the pass exists</p>
          <h3>The tools pay for the desk.</h3>
          <p>
            Brewing Paddock is a one-desk operation: the models, the data, and the edits, photos and
            stories we publish every race week. The editorial side stays free. The pass is how the
            part that costs money to make keeps getting made.
          </p>
          <a
            className="mono text-link"
            href={instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Follow the visual work · @{instagramHandle} ↗
          </a>
        </div>

        <div className="pricing-close">
          <p>One pass. Both models. Every record.</p>
          <span className="mono pricing-close-price">{price.line}</span>
          <Link className="mono text-link" href="/unlock">
            Owner? Sign in ↗
          </Link>
        </div>
      </div>
    </div>
  );
}
