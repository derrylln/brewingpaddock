import type { Metadata } from "next";
import PaywallGate from "@/components/PaywallGate";
import PredictLastRound from "@/components/PredictLastRound";
import PredictPreview from "@/components/PredictPreview";
import PredictRecordPanel from "@/components/PredictRecordPanel";
import Predictor from "@/components/Predictor";
import { isOwner } from "@/lib/owner";
import { getPredictRecord } from "@/lib/predict-record";
import { passPrice } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Race predictor",
  description:
    "A seeded Monte Carlo forecast for the next Grand Prix, built on qualifying pace, recent form, championship weight, consistency and team strength.",
};

/** The page is rendered per request: the pass decides what is in the HTML. */
export const dynamic = "force-dynamic";

export default async function PredictPage() {
  const owner = await isOwner();
  const price = passPrice();
  // Visitors without the pass get the last completed round in full, so the
  // model can be judged on a real call without giving away this weekend's grid.
  const lastRound = owner
    ? null
    : (await getPredictRecord().catch(() => null))?.rows[0] ?? null;

  return (
    <div className="page">
      <div className="shell">
        <header className="page-head">
          <p className="mono kicker-red">04 / Race predictor</p>
          <h1 className="page-title">
            The grid,
            <br />
            <em>simulated.</em>
          </h1>
          <p className="page-deck">
            Five weighted factors, four thousand seeded races, one probability table. Built from
            every classification of the season so far — and honest about the things a model cannot
            see. Below it, the record: every pre-race ranking frozen when it was made and scored
            against the classification, with older rounds replayed on the data of the time.
          </p>
        </header>
        {owner ? (
          <>
            <Predictor />
            <PredictRecordPanel />
          </>
        ) : (
          <>
            <PredictLastRound row={lastRound} />
            <PaywallGate
              title="The whole grid, behind the pass"
              copy="Podium and win probabilities, the factor breakdown, the backtest and the live board for this weekend. Last round's ranking stays public."
              price={price}
              height={620}
            >
              <PredictPreview />
            </PaywallGate>
            {/* The record's headline numbers stay public: the hit rate is the pitch. */}
            <PredictRecordPanel locked />
          </>
        )}
      </div>
    </div>
  );
}
